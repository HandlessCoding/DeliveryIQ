"use strict";

const assert = require("node:assert/strict");
const http = require("node:http");
const {test} = require("node:test");
const {replay} = require("../ops-site/lib/replay");
const handleReplay = require("../ops-site/api/replay");

const model = (query = "") => replay(new URLSearchParams(query));
const last = data => data.timeline.at(-1);

test("known Rio cohort starts without evidence and retains every issued edition", () => {
  const data = model();
  assert.match(data.version, /^replay-v1-[a-f0-9]{12}$/);
  assert.match(data.sourceFingerprint, /^[a-f0-9]{64}$/);
  assert.deepEqual(data.settings, {date: "2018-03-06", state: "RJ", delay: 8, duplicates: 50, step: 0});
  assert.deepEqual(data.cohort, {due: 217, baseline: 0.13244, publishedOverdue: 38, simulatedConfirmations: 4});
  assert.equal(data.timeline[0].issuedOverdue, null);
  assert.equal(data.timeline[0].currentOverdue, null);
  assert.deepEqual(data.editions.map(item => item.overdue), [42, 40, 39, 38]);
  assert.deepEqual(data.editions.map(item => item.kind), ["issue", "revision", "revision", "revision"]);
  assert.ok(data.timeline.slice(data.editions[0].step).every(item => item.issuedOverdue === 42));
  assert.deepEqual(data.comparison, {baselineIssued: 38, scenarioIssued: 42, finalOverdue: 38});
});

test("duplicates leave evidence and edition history unchanged", () => {
  const none = model("duplicates=0");
  const all = model("duplicates=100");
  assert.equal(last(none).duplicateAttempts, 0);
  assert.equal(last(all).duplicateAttempts, 3);
  assert.deepEqual(all.comparison, none.comparison);
  assert.equal(last(all).lateConfirmations, 4);
  assert.deepEqual(all.editions.map(({step, ...edition}) => edition), none.editions.map(({step, ...edition}) => edition));
  for (const duplicate of all.timeline.filter(event => event.kind === "duplicate")) {
    const before = all.timeline[duplicate.step - 1];
    const original = all.timeline.find(event => event.kind === "receipt" && event.deliveryId === duplicate.deliveryId);
    assert.equal(duplicate.confirmationCount, original.confirmationCount);
    assert.equal(duplicate.eventAt, original.eventAt);
    assert.ok(duplicate.receivedAt > original.receivedAt);
    assert.equal(duplicate.currentOverdue, before.currentOverdue);
    assert.equal(duplicate.issuedOverdue, before.issuedOverdue);
    assert.equal(duplicate.revisionOverdue, before.revisionOverdue);
    assert.equal(duplicate.duplicateAttempts, before.duplicateAttempts + 1);
    assert.equal(duplicate.lateConfirmations, before.lateConfirmations);
  }
});

test("the cutoff includes receipts exactly on time; a 24-hour delay changes the issue, not the final total", () => {
  const instant = model("delay=0");
  const onTime = model("delay=1");
  const partial = model("delay=2");
  const delayed = model("delay=24");
  assert.equal(instant.comparison.scenarioIssued, 38);
  assert.equal(instant.editions.length, 1);
  const issue = onTime.editions[0];
  const simultaneous = onTime.timeline[issue.step - 1];
  assert.equal(simultaneous.kind, "receipt");
  assert.equal(simultaneous.receivedAt, issue.receivedAt);
  assert.equal(onTime.comparison.scenarioIssued, 38);
  assert.equal(partial.comparison.scenarioIssued, 39);
  assert.equal(last(partial).lateConfirmations, 1);
  assert.equal(delayed.comparison.scenarioIssued, 42);
  assert.equal(last(delayed).lateConfirmations, 4);
  assert.equal(delayed.comparison.finalOverdue, instant.comparison.finalOverdue);
  for (const event of delayed.timeline.filter(item => item.kind === "receipt")) {
    assert.equal(Date.parse(event.receivedAt) - Date.parse(event.eventAt), 86400000);
  }
});

test("independent available cohorts and cohorts with no synthetic receipts", () => {
  assert.equal(model("date=2018-03-06&state=SP").cohort.due, 763);
  assert.equal(model("date=2018-03-07&state=SP").cohort.publishedOverdue, 60);
  assert.equal(model("date=2018-03-07&state=RJ").comparison.finalOverdue, 61);
  const empty = model("state=AM&duplicates=100&delay=24");
  assert.deepEqual(empty.timeline.map(event => event.kind), ["start", "cohort", "issue"]);
  assert.deepEqual(empty.comparison, {baselineIssued: 0, scenarioIssued: 0, finalOverdue: 0});
});

test("resume only changes the requested cursor and preserves a deterministic source and schedule", () => {
  const query = "date=2018-03-07&state=SP&delay=24&duplicates=100";
  const start = model(query);
  const resumed = model(query + "&step=" + start.maxStep);
  assert.equal(start.maxStep, 11);
  assert.equal(resumed.settings.step, 11);
  assert.deepEqual({...resumed, settings: {...resumed.settings, step: 0}}, start);
  assert.deepEqual(resumed.timeline[resumed.settings.step], last(start));
  for (const [index, entry] of start.timeline.entries()) {
    assert.equal(entry.step, index);
    if (index > 1) assert.ok(entry.receivedAt >= start.timeline[index - 1].receivedAt);
  }
});

test("HTTP handler enforces method, query contract, cohort availability, and request size", async () => {
  const server = http.createServer(handleReplay);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/replay`;
    const valid = await fetch(url + "?date=2018-03-07&state=SP&delay=24&duplicates=100&step=11");
    assert.equal(valid.status, 200);
    assert.equal(valid.headers.get("content-type"), "application/json; charset=utf-8");
    assert.equal(valid.headers.get("cache-control"), "no-store");
    assert.deepEqual(await valid.json(), model("date=2018-03-07&state=SP&delay=24&duplicates=100&step=11"));

    for (const [query, status, code, field] of [
      ["?data=arbitrary", 400, "unknown_parameter", "data"],
      ["?dup%6cicates=0&duplicates=1", 400, "repeated_parameter", "duplicates"],
      ["?date=2018-02-30", 400, "invalid_date", "date"],
      ["?date=2018-99-99", 400, "invalid_date", "date"],
      ["?date=2022-03-06", 404, "date_unavailable", "date"],
      ["?state=rj", 400, "invalid_state", "state"],
      ["?state=RJ%0A", 400, "invalid_state", "state"],
      ["?state=ZZ", 404, "cohort_unavailable", "state"],
      ["?delay=25", 400, "invalid_range", "delay"],
      ["?delay=1%0A", 400, "invalid_range", "delay"],
      ["?delay=1.5", 400, "invalid_range", "delay"],
      ["?duplicates=-1", 400, "invalid_range", "duplicates"],
      ["?duplicates=101", 400, "invalid_range", "duplicates"],
      ["?step=12", 400, "invalid_range", "step"],
      ["?state=AM&step=3", 400, "step_unavailable", "step"],
      ["?data=" + "a".repeat(1024), 414, "url_too_long", undefined],
    ]) {
      const result = await fetch(url + query);
      assert.equal(result.status, status, query);
      const {error} = await result.json();
      assert.equal(error.code, code, query);
      assert.equal(error.field, field, query);
    }
    const post = await fetch(url, {method: "POST", body: "{}"});
    assert.equal(post.status, 405);
    assert.equal(post.headers.get("allow"), "GET");
    assert.equal((await post.json()).error.code, "method_not_allowed");
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

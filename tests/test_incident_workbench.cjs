const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const base = path.resolve(__dirname, "../ops-site/dist");
const ctx = vm.createContext({window: {}});
for (const script of ["ops-data.js", "incident-workbench.js"]) {
  vm.runInContext(fs.readFileSync(path.resolve(base, script), "utf8"), ctx);
}
const model = ctx.window.DELIVERY_INCIDENTS;
const alerts = model.extractAlerts(ctx.window.DELIVERY_OPS.daily);
const known = new Set(alerts.map(a => a.id));
const id = "olist-issued:2018-03-07:RJ";
const at = "2026-12-04T17:00:00.000Z";
const store = initial => {
  const data = new Map(initial === undefined ? [] : [[model.KEY, initial]]);
  return {getItem: key => data.get(key) ?? null, setItem: (key, val) => data.set(key, val)};
};

test("historical incident candidates match published alerts, excluding cooldown-only qualifications", () => {
  assert.equal(alerts.length, ctx.window.DELIVERY_OPS.evaluation.relative.holdout.historical_notifications);
  assert.equal(known.size, alerts.length);
  assert.ok(known.has(id));
  assert.ok(!known.has("olist-issued:2018-03-06:RJ"));
  const a = alerts.find(a => a.id === id);
  assert.equal(a.overdue, 61);
  assert.equal(a.pre + a.post, a.overdue);
});

test("claim, reassign, resolve and reload keep immutable, ordered activity", () => {
  const storage = store();
  const original = model.readStorage(storage).state;
  const claim = model.record(storage, known, id, {action:"claim", analyst:"  QA Analyst  "}, at);
  assert.equal(original.cases[id], undefined);
  assert.equal(model.incidentFrom(claim.cases[id]).assignee, "QA Analyst");
  model.record(storage, known, id, {action:"assign", analyst:"On-call"}, "2026-12-04T16:00:00.000Z");
  model.record(storage, known, id, {action:"close", analyst:"On-call", decision:"investigate",
    note:" Check dispatch and compare carrier events. "}, "2026-12-04T17:02:00.000Z");
  const reload = model.readStorage(storage);
  assert.equal(reload.issue, null);
  const record = model.incidentFrom(reload.state.cases[id]);
  assert.equal(record.status, "resolved");
  assert.equal(record.assignee, "On-call");
  assert.equal(record.decision, "investigate");
  assert.equal(record.events[2].note, "Check dispatch and compare carrier events.");
  assert.deepEqual(Array.from(record.events, e => e.action), ["claim", "assign", "close"]);
  assert.equal(record.events[0].at, record.events[1].at);
  assert.equal(claim.cases[id].length, 1);
  assert.throws(() => model.record(storage, known, id, {action:"assign", analyst:"Other"}, at), /changed/);
  assert.equal(model.readStorage(storage).state.cases[id].length, 3);
});

test("unknown alerts, stale assignees and invalid notes or aliases are rejected", () => {
  const storage = store();
  const claim = {action:"claim", analyst:"QA"};
  assert.throws(() => model.record(storage, known, "olist-issued:2018-03-06:RJ", claim, at), /published/);
  assert.throws(() => model.record(storage, known, id, {action:"claim", analyst:" "}, at), /alias/);
  model.record(storage, known, id, claim, at);
  assert.throws(() => model.record(storage, known, id, claim, at), /changed/);
  assert.throws(() => model.record(storage, known, id, {action:"close", analyst:"Other", decision:"dismiss", note:"Note"}, at), /assignee/);
  assert.throws(() => model.record(storage, known, id, {action:"close", analyst:"QA", decision:"dismiss", note:"x".repeat(501)}, at), /500/);
  const r = model.readStorage(storage);
  assert.equal(r.state.cases[id].length, 1);
});

test("storage error, schema mismatch and corruption are never overwritten", () => {
  for (const raw of [
    "{",
    JSON.stringify({version:2, cases:{}}),
    JSON.stringify({version:1, cases:{[id]:[{action:"assign", analyst:"QA", at}]}}),
    JSON.stringify({version:1, cases:{[id]:[{action:"claim", analyst:null, at}]}}),
    JSON.stringify({version:1, cases:{[id]:[{action:"claim", analyst:"QA", at},
      {action:"close", analyst:"QA", decision:"dismiss", note:null, at}]}}),
    JSON.stringify({version:1, cases:JSON.parse('{"__proto__":[]}')}),
  ]) {
    const storage = store(raw);
    assert.equal(model.readStorage(storage).issue, "corrupt");
    assert.throws(() => model.record(storage, known, id, {action:"claim", analyst:"QA"}, at), /not writable/);
    assert.equal(storage.getItem(model.KEY), raw);
  }
  assert.equal(model.readStorage(undefined).issue, "unavailable");
  const blocked = {getItem: () => null, setItem: () => { throw Error("Quota"); }};
  assert.throws(() => model.record(blocked, known, id, {action:"claim", analyst:"QA"}, at), /Nothing was recorded/);
});

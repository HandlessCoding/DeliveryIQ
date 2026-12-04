"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {test} = require("node:test");
const vm = require("node:vm");
const {replay} = require("../ops-site/lib/replay");

const dist = path.join(__dirname, "../ops-site/dist");
const html = fs.readFileSync(path.join(dist, "index.html"), "utf8");
const script = fs.readFileSync(path.join(dist, "replay-session-ui.js"), "utf8");
const settle = () => new Promise(resolve => setImmediate(resolve));
const response = (body, ok = true) => ({
  headers: {get: () => "application/json"}, ok, json: async () => body,
});

function setup(bookmark) {
  const nodes = new Map();
  const seen = [];
  const pending = [];
  const defaults = html.matchAll(/\bid="([^"]+)"[^>]*>/g);
  for (const [markup, id] of defaults) {
    const handlers = new Map();
    if (nodes.has(id)) throw new Error("Duplicate ID: " + id);
    nodes.set(id, {
      value: markup.match(/value="([^"]+)"/)?.[1] || "", hidden: /\bhidden\b/.test(markup),
      options: [], textContent: "", disabled: false,
      addEventListener(event, handler) { handlers.set(event, handler); },
      replaceChildren(...options) { this.options = options; },
      fire(event) { handlers.get(event)({preventDefault() {}}); },
    });
  }
  const origin = "https://example.test";
  const version = replay(new URLSearchParams()).version;
  const url = new URL(bookmark
    ? origin + "/?date=2018-03-06&state=RJ&delay=8&duplicates=50&step=4&rev=" + version + "#replay-sessions"
    : origin);
  const primaryShare = [];
  const window = {
    location: url,
    DELIVERY_OPS: {daily: {"2018-03-06": [["RJ"], ["SP"]], "2018-03-07": [["SP"]]}},
    DELIVERY_CASE_LINK: {bindShare(name, checkpoint) {
      primaryShare.push(checkpoint);
      return {clear() {}};
    }},
  };
  function fetch(url, options) {
    const params = new URL(url, origin).searchParams;
    seen.push({params, signal: options.signal});
    if (pending.length) return pending.shift()(params);
    return Promise.resolve(response(replay(params)));
  }
  nodes.get("state").options = [{value:"RJ", textContent:"Rio de Janeiro"}, {value:"SP", textContent:"São Paulo"}];
  const document = {getElementById: id => nodes.get(id)};
  const Option = function (label, value) { this.label = label; this.value = value; };
  vm.runInNewContext(script, {window, document, Option, AbortController, fetch, setTimeout, clearTimeout, URL, URLSearchParams});
  const node = id => nodes.get("replay-session-" + id);
  return {node, url, seen, pending, share: () => primaryShare[0](url.href)};
}

test("alternate queries the same cohort, initially matches primary time and keeps the original bookmark", async () => {
  const app = setup(true);
  await settle();
  const originalLocation = app.url.href, share = app.share();
  assert.match(app.node("cursor").textContent, /Step 4 of 10/);
  app.node("alternate-form").fire("submit");
  await settle();
  assert.deepEqual(Object.fromEntries(app.seen.at(-1).params), {
    date: "2018-03-06", state: "RJ", delay: "0", duplicates: "0", step: "0",
  });
  assert.equal(app.node("alternate-result").hidden, false);
  assert.equal(app.node("primary-issued").textContent, "42 of 217 overdue");
  assert.equal(app.node("alternate-issued").textContent, "38 of 217 overdue");
  assert.equal(app.node("primary-final").textContent, app.node("alternate-final").textContent);
  assert.match(app.node("alternate-checkpoint").textContent, /Step 5 of 5 · Complete/);
  app.node("alternate-prev").fire("click");
  assert.match(app.node("alternate-checkpoint").textContent, /Step 4 of 5/);
  assert.equal(app.node("alternate-issued").textContent, "Not issued");
  assert.equal(app.share(), share);
  assert.equal(app.url.href, originalLocation);
  app.node("alternate-match").fire("click");
  assert.match(app.node("alternate-cursor").textContent, /Alternate Step 5 of 5/);
  app.node("step").fire("click");
  assert.match(app.node("primary-checkpoint").textContent, /Step 5 of 10/);
  assert.equal(app.node("primary-duplicates").textContent, 1);
  assert.match(app.node("alternate-checkpoint").textContent, /Step 5 of 5/);
  assert.equal(app.seen.length, 2);
});

test("alternate delay and duplicate settings produce independent evidence without moving a primary at step zero", async () => {
  const app = setup(false);
  app.node("delay").value = "0";
  app.node("form").fire("submit");
  await settle();
  app.node("alternate-delay").value = "24";
  app.node("alternate-duplicate-rate").value = "100";
  app.node("alternate-form").fire("submit");
  await settle();
  assert.match(app.node("alternate-checkpoint").textContent, /Step 0 of 11/);
  assert.equal(app.node("alternate-prev").disabled, true);
  for (let i = 0; i < 11; i++) app.node("alternate-next").fire("click");
  assert.equal(app.node("alternate-next").disabled, true);
  assert.equal(app.node("alternate-duplicates").textContent, 3);
  assert.equal(app.node("alternate-late").textContent, 4);
  assert.equal(app.node("alternate-revised").textContent, "38 of 217 overdue");
  assert.match(app.node("cursor").textContent, /Step 0 /);
  assert.equal(app.node("primary-full-issue").textContent, "38 of 217 overdue");
  assert.equal(app.node("alternate-full-issue").textContent, "42 of 217 overdue");
});

test("failed and mismatched alternate requests leave the last comparison intact", async () => {
  const app = setup(true);
  await settle();
  app.node("alternate-form").fire("submit");
  await settle();
  app.pending.push(async () => response({error: {message:"Replay is unavailable"}}, false));
  app.node("alternate-form").fire("submit");
  await settle();
  assert.match(app.node("alternate-status").textContent, /Replay is unavailable.*previous alternate/);
  app.pending.push(async params => response({...replay(params), version: "different-version"}));
  app.node("alternate-form").fire("submit");
  await settle();
  assert.match(app.node("alternate-status").textContent, /different version.*previous alternate/);
  assert.equal(app.node("alternate-result").hidden, false);
  assert.equal(app.node("alternate-issued").textContent, "38 of 217 overdue");
  assert.match(app.node("cursor").textContent, /Step 4 of 10/);
});

test("changing the primary cancels an in-flight alternate request without displaying stale data", async () => {
  const app = setup(true);
  await settle();
  let finish;
  app.pending.push(params => new Promise(resolve => { finish = () => resolve(response(replay(params))); }));
  app.node("alternate-form").fire("submit");
  const pending = app.seen.at(-1);
  app.node("state").value = "SP";
  app.node("state").fire("input");
  assert.equal(pending.signal.aborted, true);
  app.node("form").fire("submit");
  await settle();
  finish();
  await settle();
  assert.equal(app.node("alternate-result").hidden, true);
  assert.equal(app.node("alternate-status").textContent, "");
  assert.match(app.node("status").textContent, /São Paulo/);
});

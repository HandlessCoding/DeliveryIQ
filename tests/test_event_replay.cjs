const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const sandbox = vm.createContext({window: {}});
for (const name of ["ops-data", "lag-data", "event-replay"]) {
  vm.runInContext(fs.readFileSync(path.join(root, "ops-site", "dist", name + ".js"), "utf8"), sandbox);
}
const {DELIVERY_OPS: ops, DELIVERY_LAG: lag, DELIVERY_EVENT_REPLAY: engine} = sandbox.window;
const demo = engine.build(ops, lag);
const rowForRio = rows => rows.find(row => row.state === "RJ");

test("receipt batches revise current evidence without rewriting any published edition", () => {
  const initial = engine.advance(engine.start(), demo, 2);
  const issued = initial.editions[0];
  const final = engine.advance(initial, demo, 50);
  assert.equal(final.cursor, demo.events.length);
  assert.ok(Object.isFrozen(issued) && Object.isFrozen(issued.rows) && Object.isFrozen(rowForRio(issued.rows)));
  assert.equal(final.editions[0], issued);
  assert.deepEqual(Array.from(final.editions, edition => [edition.id, rowForRio(edition.rows).overdue]),
    [["2018-03-06:v1", 42], ["2018-03-06:v2", 40], ["2018-03-06:v3", 38], ["2018-03-07:v1", 61]]);
  assert.equal(issued.queue[0].state, "RJ");
  assert.equal(final.editions[1].queue.length, 0);
  assert.equal(final.editions[2].queue.length, 0);
  assert.equal(final.editions[3].queue[0].state, "RJ");
  assert.equal(final.late, lag.delayed_scans);
  assert.equal(final.duplicates, 2);
  assert.equal(final.accepted + final.duplicates, demo.events.length);
  assert.equal(ops.daily[demo.original].find(row => row[0] === "RJ")[2], 38);
});

test("duplicate delivery and conflicting reuse of a key never apply twice", () => {
  const afterFirstReceipt = engine.advance(engine.start(), demo, 4);
  const duplicate = engine.advance(afterFirstReceipt, demo);
  assert.equal(afterFirstReceipt.cohorts, duplicate.cohorts);
  assert.equal(afterFirstReceipt.editions, duplicate.editions);
  assert.equal(duplicate.late, 2);
  assert.equal(duplicate.duplicates, 2);
  const newAttempt = {...demo.events[4], count: 1};
  const conflict = engine.apply(afterFirstReceipt, newAttempt, demo.rule);
  assert.equal(conflict.conflicts, 1);
  assert.equal(conflict.cohorts, afterFirstReceipt.cohorts);
  assert.equal(conflict.editions, afterFirstReceipt.editions);
  assert.equal(conflict.late, 2);
  assert.equal(conflict.log.at(-1).outcome, "conflict");
  assert.equal(conflict.seen, afterFirstReceipt.seen);
});

test("step size cannot change the results or the accepted arrival order", () => {
  const full = engine.advance(engine.start(), demo, 50);
  for (const batchSize of [1, 2, 4]) {
    let replay = engine.start();
    while (replay.cursor < demo.events.length) replay = engine.advance(replay, demo, batchSize);
    assert.deepEqual(replay, full);
  }
});

test("rejects invalid inputs and cannot issue a redundant revision", () => {
  const state = engine.advance(engine.start(), demo, 2);
  assert.throws(() => engine.apply(state, demo.events[0], demo.rule), /order/);
  assert.throws(() => engine.apply(state,
    {...demo.events[3], received:"2018-02-30T08:30:00Z"}, demo.rule), /order/);
  assert.throws(() => engine.apply(state, {...demo.events[3], count:999}, demo.rule), /receipt/);
  assert.throws(() => engine.apply(state, demo.events[5], demo.rule), /requires evidence/);
  assert.equal(state.editions.length, 1);
  assert.equal(rowForRio(state.cohorts[demo.original]).overdue, 42);
  assert.equal(engine.build({...ops, daily:{}}, lag), null);
});

test("playback controls pause and change speed without skipping an arrival", () => {
  class Element {
    constructor() {
      this.options = [];
      this.children = [];
      this.handlers = {};
      this.value = "";
    }
    add(option) {
      this.options.push(option);
      if (!this.value) this.value = option.value;
    }
    append(child) { this.children.push(child); }
    replaceChildren(...children) { this.children = children; }
    addEventListener(name, handler) { this.handlers[name] = handler; }
  }

  const elements = new Map(), timers = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  };
  let id = 0;
  const env = vm.createContext({
    window: {...sandbox.window,
      setInterval: (fn, ms) => (timers.set(++id, {fn, ms}), id),
      clearInterval: timer => timers.delete(timer)},
    document: {getElementById: element, createElement: () => new Element()},
    Option: class {
      constructor(textContent, value) { Object.assign(this, {textContent, value}); }
    },
  });
  element("state").add({value:"RJ", textContent:"Rio de Janeiro"});
  element("event-speed").value = "1";
  vm.runInContext(fs.readFileSync(path.join(root, "ops-site/dist/event-replay-ui.js"), "utf8"), env);

  assert.equal(element("event-dashboard").hidden, false);
  element("event-step").handlers.click();
  assert.match(element("event-progress").textContent, /^Arrival 1 of 10/);
  element("event-play").handlers.click();
  assert.equal(timers.get(1).ms, 1000);
  timers.get(1).fn();
  assert.equal(element("event-frozen").textContent, "42 of 217 overdue");
  element("event-speed").value = "4";
  element("event-speed").handlers.change();
  assert.equal(timers.has(1), false);
  assert.equal(timers.get(2).ms, 250);
  timers.get(2).fn();
  assert.match(element("event-progress").textContent, /^Arrival 3 of 10.*Duplicate ignored/);
  element("event-pause").handlers.click();
  assert.equal(timers.size, 0);

  while (!element("event-step").disabled) element("event-step").handlers.click();
  assert.equal(element("event-evidence").textContent, "38 of 217 overdue");
  assert.equal(element("event-frozen").textContent, "42 of 217 overdue");
  assert.equal(element("event-late").textContent, 4);
  assert.equal(element("event-duplicates").textContent, 2);
  element("event-day").value = "2018-03-07";
  element("event-day").handlers.change();
  assert.equal(element("event-evidence").textContent, "61 of 287 overdue");
  element("event-reset").handlers.click();
  assert.equal(element("event-day").value, "2018-03-06");
  assert.equal(element("event-evidence").textContent, "Waiting for cohort");
  assert.equal(element("event-play").disabled, false);
});

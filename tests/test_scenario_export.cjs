const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const ctx = vm.createContext({window: {}});
for (const name of ["scenario-data.js", "ops-data.js"]) {
  vm.runInContext(fs.readFileSync(path.join(root, "ops-site", "dist", name), "utf8"), ctx);
}
const scenarios = ctx.window.DELIVERY_SCENARIOS;
const original = ctx.window.DELIVERY_OPS;

test("every exported counterfactual reconciles to unchanged historical totals", () => {
  assert.equal(scenarios.simulated, true);
  assert.deepEqual([...scenarios.hours], [6, 12, 24]);
  const dates = Object.keys(scenarios.days);
  assert.equal(dates[0], scenarios.start);
  assert.equal(dates.at(-1), scenarios.end);
  for (const [date, states] of Object.entries(scenarios.days)) {
    const history = new Map(original.daily[date].map(row => [row[0], row]));
    for (const [state, data] of Object.entries(states)) {
      const source = history.get(state);
      assert.ok(source);
      const [due, overdue, pre, post] = data;
      assert.deepEqual([due, overdue, pre, post], [...source.slice(1, 5)]);
      assert.equal(pre + post, overdue);
      let prior = 0;
      for (const [hidden, hiddenPost] of data[8]) {
        assert.ok(hidden >= prior && hidden <= due - overdue);
        assert.ok(hiddenPost >= 0 && hiddenPost <= hidden);
        prior = hidden;
      }
    }
  }
});

test("public example and summary describe computed changes", () => {
  const [date, state, hours] = scenarios.example;
  const row = scenarios.days[date][state];
  const [hidden,,newRank] = row[8][scenarios.hours.indexOf(hours)];
  assert.ok(hidden > 0 && newRank === 1 && row[6] === null);
  for (const summary of Object.values(scenarios.stats)) {
    assert.ok(summary.comparable > 0);
    assert.ok(summary.top_priority_changed <= summary.rank_changed);
    assert.ok(summary.crossed_threshold <= summary.changed_counts);
    assert.ok(summary.changed_counts <= summary.comparable);
  }
});

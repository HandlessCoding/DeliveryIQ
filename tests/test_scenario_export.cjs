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

test("walkthrough examples match the exported baseline and delay", () => {
  const [date, state, hours] = scenarios.example;
  assert.deepEqual([date, state, hours], ["2018-02-16", "RJ", 24]);
  const delayIndex = scenarios.hours.indexOf(hours);
  const rio = scenarios.days[date][state];
  const saoPaulo = scenarios.days[date].SP;
  assert.deepEqual([rio[1], rio[1] + rio[8][delayIndex][0], rio[6], rio[8][delayIndex][2]],
    [33, 37, null, 1]);
  assert.deepEqual([saoPaulo[1], saoPaulo[1] + saoPaulo[8][delayIndex][0],
    saoPaulo[6], saoPaulo[8][delayIndex][2]], [30, 32, null, null]);
});

test("comparison renders all delays once and does not change with selection", () => {
  class Element {
    constructor() {
      this.children = [];
      this.options = [];
      this.style = {};
      this.events = {};
    }
    append(...children) { this.children.push(...children); }
    add(option) { this.options.push(option); }
    addEventListener(event, listener) { this.events[event] = listener; }
    replaceChildren() { this.children = []; }
    setAttribute() {}
  }
  const elements = new Map();
  function getElementById(id) {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  }
  const e = getElementById;
  const sandbox = vm.createContext({
    window: {DELIVERY_SCENARIOS: scenarios},
    document: {getElementById, createElement: () => new Element()},
    Option: class { constructor(textContent, value) { Object.assign(this, {textContent, value}); } },
  });
  e("state").value = "RJ";
  vm.runInContext(fs.readFileSync(path.join(root, "ops-site/dist/scenario.js"), "utf8"), sandbox);
  assert.equal(e("scenario-compare").hidden, false);
  const rows = [...e("scenario-bars").children];
  assert.deepEqual(rows.map(r => [r.children[0].textContent, r.children[2].textContent]),
    [["6 hours", "21 of 991"], ["12 hours", "28 of 991"], ["24 hours", "33 of 991"]]);
  const widths = rows.map(r => parseFloat(r.children[1].children[0].style.width));
  assert.ok(widths[0] < widths[1] && widths[1] < widths[2] && widths[2] === 100);
  e("scenario-state").value = "SP";
  e("scenario-delay").value = "6";
  e("scenario-delay").events.change();
  assert.equal(e("scenario-state").value, "SP");
  assert.equal(e("state").value, "RJ");
  assert.deepEqual(e("scenario-bars").children, rows);
  assert.equal(rows.length, 3);
  assert.equal(e("scenario-impact").children.at(-1).children[1].textContent, "21");
  e("scenario-example").events.click();
  assert.equal(e("scenario-delay").value, "24");
  assert.equal(e("scenario-impact").children.at(-1).children[1].textContent, "33");
});

test("case links round-trip a published case without inheriting old query parameters", () => {
  const sandbox = vm.createContext({window: {}, URL});
  vm.runInContext(fs.readFileSync(path.join(root, "ops-site/dist/case-link.js"), "utf8"), sandbox);
  const {parse, build} = sandbox.window.DELIVERY_CASE_LINK;
  const canonical = "https://deliveryiq-lemon.vercel.app/?ref=old#replay";
  const selection = ["2018-02-16", "SP", "6"];
  const href = build(canonical, scenarios, selection);
  assert.equal(href, "https://deliveryiq-lemon.vercel.app/?date=2018-02-16&state=SP&delay=6#scenario");
  assert.deepEqual([...parse(href, scenarios).selection], selection);
  assert.equal(parse(href, scenarios).invalid, false);
  assert.equal(parse(canonical, scenarios).invalid, false);
  assert.equal(parse(href.replace("#scenario", "#replay"), scenarios).selection, null);
  assert.equal(build(canonical, scenarios, ["2018-02-16", "ZZ", "6"]), null);

  const missing = Object.keys(scenarios.days).find(day => !Object.hasOwn(scenarios.days[day], "AC"));
  assert.ok(missing);
  for (const raw of [
    "date=2018-02-16&state=SP",
    "date=2018-02-16&state=SP&delay=06",
    "date=2018-02-30&state=SP&delay=6",
    "date=2018-02-16&state=__proto__&delay=6",
    "date=2018-02-16&state=SP&delay=6&state=RJ",
    "date=" + missing + "&state=AC&delay=6",
  ]) {
    const result = parse("https://deliveryiq-lemon.vercel.app/?" + raw + "#scenario", scenarios);
    assert.equal(result.selection, null);
    assert.equal(result.invalid, true);
  }
});

test("policy URLs preserve both settings without overriding the scenario", () => {
  const sandbox = vm.createContext({window: {}, URL});
  for (const f of ["case-link.js", "analyst-data.js"]) {
    vm.runInContext(fs.readFileSync(path.join(root, "ops-site/dist", f), "utf8"), sandbox);
  }
  const {parse, parsePolicy, buildPolicy} = sandbox.window.DELIVERY_CASE_LINK;
  const data = sandbox.window.DELIVERY_ANALYST;
  const href = buildPolicy("https://deliveryiq-lemon.vercel.app/?date=2018-02-16&state=SP&delay=6#scenario",
    data, ["2", "relative"]);
  assert.equal(href, "https://deliveryiq-lemon.vercel.app/?slots=2&outcome=relative#policy-lab");
  assert.deepEqual([...parsePolicy(href, data).selection], ["2", "relative"]);
  assert.equal(parse(href, scenarios).selection, null);
  assert.equal(parsePolicy(href.replace("#policy-lab", "#scenario"), data).selection, null);
  for (const query of ["slots=2", "slots=5&outcome=all", "slots=all&outcome=unknown",
    "slots=1&slots=2&outcome=all", "slots=__proto__&outcome=all"]) {
    assert.equal(parsePolicy("https://deliveryiq-lemon.vercel.app/?" + query + "#policy-lab", data).invalid, true);
  }
  assert.equal(buildPolicy("https://deliveryiq-lemon.vercel.app/", data, ["5", "all"]), null);
});

test("the brief preserves scenario evidence, distinguishes missing cases and escapes document fields", () => {
  const sandbox = vm.createContext({window: {}});
  vm.runInContext(fs.readFileSync(path.join(root, "ops-site/dist/decision-brief.js"), "utf8"), sandbox);
  const {model, html} = sandbox.window.DELIVERY_DECISION_BRIEF;
  const name = state => state === "RJ" ? "Rio de Janeiro" : "São Paulo";
  const rio = model(scenarios, ["2018-02-16", "RJ", "24"], name);
  assert.deepEqual([...rio.counts], [37, 33]);
  assert.deepEqual([...rio.ranks], ["#1 in queue", "Not flagged"]);
  assert.deepEqual([...rio.stages[0]], [1, 36]);
  assert.deepEqual([...rio.stages[1]], [1, 32]);
  assert.equal(rio.hidden, 4);
  assert.equal(rio.top[1], "None");
  assert.equal(model(scenarios, ["2018-02-16", "RJ", "06"], name), null);
  assert.equal(model(scenarios, ["2018-02-16", "__proto__", "24"], name), null);
  const saoPaulo = model(scenarios, ["2018-02-16", "SP", "6"], name);
  assert.deepEqual([...saoPaulo.counts], [32, 30]);

  const report = html({...rio, stateName:"<em>Rio</em>"},
    "https://deliveryiq-lemon.vercel.app/?date=2018-02-16&state=RJ&delay=24#scenario");
  assert.match(report, /&lt;em&gt;Rio&lt;\/em&gt;/);
  assert.match(report, /37 of 173/);
  assert.match(report, /state=RJ&amp;delay=24#scenario/);
  assert.match(report, /before notification cooldown/);
  assert.doesNotMatch(report, /<script\b|<link\b|<img\b/);
});

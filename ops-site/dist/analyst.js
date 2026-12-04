(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const lab = window.DELIVERY_ANALYST, ops = window.DELIVERY_OPS;
  if (!lab || !ops?.daily) return;
  const names = new Map([...$("state").options].map(o => [o.value, o.textContent]));
  const name = state => names.get(state) || state;
  const num = new Intl.NumberFormat("en-US");
  const pct = x => x == null ? "not available" : (100 * x).toFixed(1) + "%";
  const signed = x => (x >= 0 ? "+" : "") + x.toFixed(1);
  const put = (id, value) => { $(id).textContent = value; };
  const text = (tag, value) => Object.assign(document.createElement(tag), {textContent: value});
  function row(cells) {
    const tr = document.createElement("tr");
    for (const [i, value] of cells.entries()) {
      const cell = text(i ? "td" : "th", value);
      if (!i) cell.scope = "row";
      tr.append(cell);
    }
    return tr;
  }
  function list(id, values) {
    $(id).replaceChildren(...values.map(value => text("li", value)));
  }

  const mode = $("policy-cap"), filter = $("policy-filter");
  const links = window.DELIVERY_CASE_LINK;
  const policyShare = links?.bindShare("policy", base =>
    links.buildPolicy(base, lab, [mode.value, filter.value]));
  const incomingPolicy = links?.parsePolicy(window.location.href, lab);
  if (incomingPolicy?.selection) [mode.value, filter.value] = incomingPolicy.selection;
  const dayCount = n => n === 0 ? "Same day" : n + (n === 1 ? " day" : " days");
  put("policy-scope", lab.start + " to " + lab.end + " · " + lab.planted +
    " seeded cases from the original holdout. Cooldown starts fresh on " + lab.warmup +
    ", when the public snapshot first has a full reference window.");
  function renderPolicy() {
    policyShare?.clear();
    const chosen = lab.budgets[mode.value];
    if (!chosen) return;
    $("policy-summary").replaceChildren(...[
      ["Adaptive state baseline", chosen.relative], ["Fixed rate threshold", chosen.fixed]
    ].map(([label, r]) => row([label, r.alerts + " (" + r.per_week + "/week)", r.peak_day,
      r.detected + " / " + lab.planted, r.median_days == null ? "Not applicable" : dayCount(r.median_days)])));
    const counts = {both: 0, relative: 0, fixed: 0, neither: 0};
    const matches = [];
    for (const [start, state, shape] of lab.cases) {
      const key = [start, state, shape].join("/");
      const a = chosen.relative.cases[key], b = chosen.fixed.cases[key];
      const group = a != null ? (b != null ? "both" : "relative") : (b != null ? "fixed" : "neither");
      counts[group]++;
      if (filter.value !== "all" && filter.value !== group) continue;
      matches.push(row([start, name(state), shape, a == null ? "Not caught" : dayCount(a),
        b == null ? "Not caught" : dayCount(b)]));
    }
    $("policy-cases").replaceChildren(...matches);
    put("policy-case-summary", "Showing " + matches.length + " of " + lab.planted + " cases. " +
      counts.both + " both, " + counts.relative + " adaptive only, " + counts.fixed + " fixed only, " +
      counts.neither + " neither.");
  }
  mode.addEventListener("change", renderPolicy);
  filter.addEventListener("change", renderPolicy);
  renderPolicy();
  if (incomingPolicy?.invalid) policyShare.message("That comparison link could not be opened. Showing the default view.");

  const challenge = $("challenge-day"), pick = $("challenge-pick"), reveal = $("challenge-reveal");
  const reset = $("challenge-reset");
  for (const c of lab.challenges) challenge.add(new Option(c.day, c.day));
  const getCase = () => lab.challenges.find(c => c.day === challenge.value);
  function resetChallenge() {
    const c = getCase();
    if (!c) return;
    $("challenge-answer").hidden = reset.hidden = true;
    $("challenge-later").replaceChildren();
    put("challenge-comparison", "");
    pick.disabled = false;
    pick.replaceChildren(new Option("Select a decision", ""),
      ...c.options.map(o => new Option(name(o.state), o.state)), new Option("Hold the slot", "hold"));
    reveal.disabled = true;
    $("challenge-evidence").replaceChildren(...c.options.map(o => row([name(o.state), num.format(o.due),
      pct(o.overdue / o.due), pct(o.baseline), signed(o.excess)])));
  }
  challenge.addEventListener("change", resetChallenge);
  pick.addEventListener("change", () => { reveal.disabled = !pick.value; });
  reset.addEventListener("click", () => { resetChallenge(); pick.focus(); });
  reveal.addEventListener("click", () => {
    const c = getCase(), selection = pick.value;
    if (!c || !selection || pick.disabled) return;
    const recommendation = c.recommended;
    const yourChoice = selection === "hold" ? "Hold the slot" : name(selection);
    put("challenge-comparison", "You chose: " + yourChoice + ". The adaptive queue " +
      (recommendation ? "put " + name(recommendation) + " first." : "flagged no comparable state."));
    const compared = [...new Set([selection === "hold" ? null : selection, recommendation])].filter(Boolean);
    list("challenge-later", compared.length ? compared.map(state => {
      const o = c.options.find(x => x.state === state);
      return name(state) + " on " + c.later + ": " + (o.later_due
        ? o.later_overdue + " of " + o.later_due + " overdue (" + pct(o.later_overdue / o.later_due) + ")."
        : "no recently due orders in the next window.");
    }) : ["No destination was selected or recommended, so no state outcome is shown."]);
    pick.disabled = reveal.disabled = true;
    $("challenge-answer").hidden = reset.hidden = false;
    $("challenge-result-title").focus();
  });
  resetChallenge();

  const rule = ops.evaluation.relative.holdout.rule;
  const volumePass = ok => ok ? "passes" : "does not pass";
  function renderEvidence() {
    const day = $("day").value, state = $("state").value;
    const record = ops.daily[day]?.find(r => r[0] === state);
    $("alert-evidence").hidden = !record;
    if (!record) return;
    const [, due, overdue, pre, post, baseline, excess, flagged, notified, , refDue, weeks] = record;
    put("evidence-decision", notified ? "A new alert was sent." : flagged
      ? "The state qualified, but seven-day cooldown suppressed a repeat alert."
      : "The state did not qualify for an alert.");
    const refs = [7, 14, 21, 28].map(n => {
      const prior = new Date(day + "T00:00:00Z");
      prior.setUTCDate(prior.getUTCDate() - n);
      return ops.daily[prior.toISOString().slice(0, 10)]?.find(r => r[0] === state);
    }).filter(Boolean);
    const sum = index => refs.reduce((n, r) => n + r[index], 0);
    const exact = refs.length === weeks && sum(1) === refDue && refDue > 0;
    const comparison = exact ? sum(2) / refDue : baseline;
    const gap = comparison == null ? null : overdue / due - comparison;
    const exactExcess = exact ? overdue - due * comparison : excess;
    const gapText = gap == null ? "not available" : signed(100 * gap) + " percentage points";
    const excessText = exactExcess == null ? "not available" : signed(exactExcess) + " orders";
    list("evidence-checks", [
      "Current volume: " + num.format(due) + " of 80 required (" + volumePass(due >= 80) + ").",
      "Reference volume: " + num.format(refDue) + " of 240 required across " + weeks + " of 4 windows (" +
        volumePass(refDue >= 240 && weeks === 4) + ").",
      "Rate gap: " + gapText + " versus " + (100 * rule.threshold).toFixed(0) + " points required.",
      "Excess: " + excessText + " versus " + rule.min_excess + " required."
    ]);
    put("evidence-stage", exact
      ? "Before handoff: " + pre + " overdue, " + signed(pre - due * sum(3) / refDue) +
        " versus baseline. After handoff: " + post + " overdue, " + signed(post - due * sum(4) / refDue) + " versus baseline."
      : "Before handoff: " + pre + " overdue. After handoff: " + post +
        " overdue. Full reference detail is not available in this export; overall gap and excess use the published rounded summary.");
  }
  document.addEventListener("deliveryiq:replay", renderEvidence);
  renderEvidence();
})();

(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const menu = $("site-tour-menu"), card = $("site-tour-step"), nav = $("site-tour-nav");
  if (!menu || !card || !nav) return;

  // The tour points at the existing controls. It never changes inputs, plays
  // replays, shares links, downloads files, or writes an incident for somebody.
  const chapters = [
    ["Daily operations", [
      ["Pick a day and check an alert", "#replay > .heading", ["#replay > .toolbar", "#alert-check", "#replay > .metrics"],
        "Use Previous day, Next day or the date picker. For a known example, choose March 7, 2018 and Rio de Janeiro, then Check alert for selection. The answer is for that exact state and day; another selection may have no alert."],
      ["Read the investigation queue", "#replay .workbench > :first-child", [],
        "Turn on Show all states to include unflagged destinations. The queue ranks excess overdue orders against each state’s own baseline, not simply its overdue rate. Click a destination to load its evidence."],
      ["Inspect the evidence behind a flag", "#replay .inspect", [],
        "Open Why this alert? to read the rule checks, and View recent daily rates to see the trend. Compare overdue orders before and after handoff. If Triage this alert is available, it opens that exact case in the workbench."]
    ]],
    ["Late confirmations", [
      ["Reveal late scans", "#late-scans > .panel-head", ["#late-scans .lag-grid", "#lag-separate-day"],
        "Select Reveal late scans. The original cutoff stays frozen; the revision includes the new confirmations. The next operating day is a separate result. Toggle again to hide the revision."],
      ["Simulate your own delay", "#scenario > .panel-head", ["#scenario > .scenario-toolbar", "#scenario-result", "#scenario-empty", "#scenario-compare", "#scenario > .scroll"],
        "Reset to the Rio example, then change the date, destination or 6/12/24-hour delay. Compare the cutoff with confirmations included, then scroll to the chart and table for the effect across the held-out replay."],
      ["Share a scenario or export a brief", "#scenario .case-share", ["#scenario-result"],
        "Select Share this case, then Copy link to preserve the exact date, destination and delay. Download decision brief saves an HTML snapshot of the scenario and its evidence. Load a valid scenario first if the buttons are disabled."]
    ]],
    ["Alert rules and analyst practice", [
      ["Read the held-out backtest", "#evaluation > h2", ["#evaluation .scroll"],
        "Compare the rules by synthetic disruptions surfaced, historical notification workload and median delay. These dates weren’t used to tune the rules. Historical notifications are not a false-positive count."],
      ["Test a capacity limit", "#policy-lab > .scenario-toolbar", ["#policy-lab .case-share", "#policy-lab .scroll", "#policy-lab details"],
        "Try one daily slot, then No cap. Compare the workload and cases detected. Filter the individual cases to see which rule caught them, and use Share this comparison to save the selected cap and filter."],
      ["Make an analyst decision", "#challenge > .scenario-toolbar", ["#challenge .scroll", "#challenge-answer"],
        "Pick a day, review the cutoff evidence and choose a destination or hold your one slot. Lock choice and reveal shows the adaptive queue’s choice and what happened later. Try this day again to reset; the later results are context, not a grade."]
    ]],
    ["Delivery Event Replay", [
      ["Play or step through arrivals", "#event-dashboard > .toolbar", ["#event-progress", "#event-dashboard .metrics", "#event-dashboard .lag-grid"],
        "Try Step one event, or select a speed and use Play events and Pause events. Switch the inspected cohort to see its own evidence. Reset event replay starts the stream over."],
      ["Tell an edition from an arrival", "#event-dashboard [aria-label='Published replay editions table']", ["#event-dashboard [aria-label='Replay arrival log table']"],
        "Step or play first if the tables are empty. The Published editions table keeps the original and lists revisions separately. In the Arrival log below, look for a repeated delivery attempt: it is logged but doesn’t count twice."]
    ]],
    ["Configurable Replay Sessions", [
      ["Load a custom replay", "#replay-session-form", ["#replay-session-status", "#replay-session-comparison", "#reviewer-walkthrough"],
        "Pick a day and destination, set receipt-delay hours and the duplicate percentage, then Load replay session. Read the issued and final totals. The separate Rio walkthrough above this form is a preconfigured example you can try instead."],
      ["Control time and share a checkpoint", "#replay-session-result > .scenario-toolbar", ["#replay-session-cursor", "#replay-session-result > .lag-grid", "#replay-session-result > .case-share"],
        "Load a replay first if needed. Play or pause it, adjust speed, step one arrival, or reset. Compare current evidence with the original edition. Pause, then use Share this checkpoint and Copy checkpoint link to reopen this exact primary step."],
      ["Compare a second arrival pattern", "#replay-session-alternate-form", ["#replay-session-alternate-result > .toolbar", "#replay-session-guide-compare-panel", "#replay-session-alternate-status"],
        "Load the primary session first, then set a different delay and duplicate rate and Load alternate run. Step the alternate independently or Match primary time. Compare current, original and revised evidence; a shared checkpoint contains only the primary."]
    ]],
    ["Incident workbench and data checks", [
      ["Claim and triage a practice incident", "#incidents > .scenario-toolbar", ["#incident-detail"],
        "Choose an issued alert, read its evidence, and claim it with a practice alias. Choose a disposition, add a sample note and Record decision. Activity history shows what happened. This stays in your browser and does not notify anyone."],
      ["Inspect the recorded pipeline checks", "#check-toggle", ["#audit"],
        "Select Show recorded refresh evidence. Compare the repeat-import results and the rejected duplicate. This is recorded evidence that the published snapshot stayed unchanged, not a button that reruns the pipeline."],
      ["Know what the source can tell you", "#tour-method", [],
        "Read the data and baseline limitations before interpreting a flag. The source and attribution links are here. Use Back to top when you’re done exploring, or finish the tour below."]
    ]]
  ];
  const steps = chapters.flatMap(([chapter, entries]) =>
    entries.map(([title, anchor, evidence, copy], index) => ({chapter, title, anchor, evidence, copy, number: index + 1, total: entries.length})));
  const links = $("site-tour-chapters");
  let index = -1, illuminated = [], activeAnchor = null;
  const focus = target => {
    target.focus({preventScroll: true});
    target.scrollIntoView({block: "start", behavior: "instant"});
  };

  for (const [name] of chapters) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = name;
    button.addEventListener("click", () => show(steps.findIndex(step => step.chapter === name)));
    links.append(button);
  }
  function clear() {
    illuminated.forEach(node => node.classList.remove("site-tour-target"));
    illuminated = [];
    document.body.classList.remove("site-tour-on");
    card.hidden = true;
    nav.hidden = true;
    index = -1;
    activeAnchor = null;
  }
  function showMenu() {
    clear();
    menu.hidden = false;
    $("site-tour-open").setAttribute("aria-expanded", "true");
    focus($("site-tour-menu-title"));
  }
  function hideMenu() {
    menu.hidden = true;
    $("site-tour-open").setAttribute("aria-expanded", "false");
  }
  function show(position) {
    clear();
    hideMenu();
    const step = steps[position];
    if (!step) return;
    const target = document.querySelector(step.anchor);
    // Results that haven't been loaded yet are hidden: show the instructions
    // at the session form instead, and already mark the requested controls.
    const anchor = target?.getClientRects().length ? target : $("replay-session-form");
    if (!anchor) return;
    index = position;
    for (const selector of [step.anchor, ...step.evidence]) {
      for (const node of document.querySelectorAll(selector)) {
        node.classList.add("site-tour-target");
        illuminated.push(node);
      }
    }
    if (!target?.getClientRects().length) {
      anchor.classList.add("site-tour-target");
      illuminated.push(anchor);
    }
    activeAnchor = anchor;
    anchor.before(card);
    $("site-tour-chapter-label").textContent = step.chapter + " · " + step.number + " of " + step.total;
    $("site-tour-step-title").textContent = step.title;
    $("site-tour-step-copy").textContent = step.copy;
    $("site-tour-progress").textContent = "Step " + (index + 1) + " of " + steps.length;
    $("site-tour-back").disabled = index === 0;
    $("site-tour-next").textContent = index === steps.length - 1 ? "Finish tour" : "Next step";
    card.hidden = false;
    nav.hidden = false;
    document.body.classList.add("site-tour-on");
    focus($("site-tour-step-title"));
  }
  function exit() {
    const restore = activeAnchor || $("site-tour-open");
    clear();
    hideMenu();
    if (!restore.matches("button, a[href], input, select, [tabindex]")) {
      restore.setAttribute("tabindex", "-1");
      restore.addEventListener("blur", () => restore.removeAttribute("tabindex"), {once: true});
    }
    restore.focus({preventScroll: true});
  }
  $("site-tour-open").addEventListener("click", showMenu);
  $("site-tour-begin").addEventListener("click", () => show(0));
  $("site-tour-menu-close").addEventListener("click", exit);
  $("site-tour-back").addEventListener("click", () => show(index - 1));
  $("site-tour-next").addEventListener("click", () => index === steps.length - 1 ? exit() : show(index + 1));
  $("site-tour-jump").addEventListener("click", showMenu);
  $("site-tour-exit").addEventListener("click", exit);
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || (index < 0 && menu.hidden)) return;
    event.preventDefault();
    exit();
  });
  for (const id of ["replay-session-guide-start", "replay-session-guide-open", "back-to-top"]) {
    $(id)?.addEventListener("click", () => { clear(); hideMenu(); }, {capture: true});
  }
  document.querySelector(".mast nav")?.addEventListener("click", event => {
    if (event.target.closest("a")) { clear(); hideMenu(); }
  });
})();

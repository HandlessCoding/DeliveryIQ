(() => {
  "use strict";
  const id = name => document.getElementById("replay-session-" + name);
  const page = document.getElementById("replay-sessions");
  const data = window.DELIVERY_OPS?.daily, links = window.DELIVERY_CASE_LINK;
  if (!page || !data || !links) return;
  const date = id("date"), state = id("state"), delay = id("delay"), duplicates = id("duplicates");
  const result = id("result"), speed = id("speed");
  const dates = Object.keys(data).sort();
  const stateNames = new Map([...document.getElementById("state").options].map(o => [o.value, o.textContent]));
  const keys = ["date", "state", "delay", "duplicates", "step"];
  const kindText = {
    start: "Waiting for the first aggregate.", cohort: "Historical cohort loaded with the simulated receipts outstanding.",
    receipt: "Confirmation batch applied.", duplicate: "Duplicate delivery ignored.",
    issue: "Original edition issued and frozen.", revision: "A new edition was recorded without replacing the original."
  };
  let loaded = null, position = 0, timer = null, playing = false, request = null;
  let alternate = null, alternatePosition = 0, alternateRequest = null;
  const alternateResult = id("alternate-result");
  const reviewCase = {date: "2018-03-06", state: "RJ", delay: 8, duplicates: 50, step: 0};
  const guideSteps = ["cutoff", "comparison", "complete"];
  const guideIntro = document.getElementById("reviewer-walkthrough");
  const spotlights = {
    intro: guideIntro, cutoff: id("guide-cutoff-panel"),
    comparison: id("guide-compare-panel"), complete: id("guide-compare-panel")
  };
  let guide = null;
  const put = (key, value) => { id(key).textContent = value; };
  const describe = (value, due) => value == null ? "Not issued" : value + " of " + due + " overdue";
  const checkpoint = base => {
    if (!loaded || playing) return null;
    const url = new URL(base);
    url.search = "";
    for (const key of keys) {
      url.searchParams.set(key, key === "step" ? position : loaded.settings[key]);
    }
    url.searchParams.set("rev", loaded.version);
    url.hash = "replay-sessions";
    return url.href;
  };
  const share = links.bindShare("replay-session", checkpoint);

  function updateStates(preferred) {
    const rows = Object.hasOwn(data, date.value) ? data[date.value] : [];
    const codes = rows.map(row => row[0])
      .sort((a, b) => (stateNames.get(a) || a).localeCompare(stateNames.get(b) || b));
    state.replaceChildren(new Option("Choose a destination", ""),
      ...codes.map(code => new Option(stateNames.get(code) || code, code)));
    state.value = codes.includes(preferred) ? preferred : "";
  }

  function stop() {
    clearTimeout(timer);
    timer = null;
    playing = false;
  }

  function stepLabel(run, step) {
    const last = run.timeline.length - 1;
    return "Step " + step + " of " + last + (step === last ? " · Complete" : "");
  }

  function describeEvent(frame) {
    return (kindText[frame.kind] || "Replay event processed.") +
      (frame.confirmationCount ? " Confirmations in batch: " + frame.confirmationCount + "." : "");
  }

  function renderCompare() {
    alternateResult.hidden = !alternate;
    if (!alternate) return;
    for (const [column, run, step] of [["primary", loaded, position], ["alternate", alternate, alternatePosition]]) {
      const frame = run.timeline[step], due = run.cohort.due;
      const values = {
        settings: run.settings.delay + "h delay · " + run.settings.duplicates + "% duplicate batches",
        checkpoint: stepLabel(run, step),
        time: frame.receivedAt ? frame.receivedAt.replace("T", " ").slice(0, 19) : "Before first arrival",
        event: describeEvent(frame),
        current: frame.currentOverdue == null ? "Waiting for cohort" : describe(frame.currentOverdue, due),
        issued: describe(frame.issuedOverdue, due),
        revised: frame.revisionOverdue == null ? "No revision yet" : describe(frame.revisionOverdue, due),
        duplicates: frame.duplicateAttempts,
        late: frame.lateConfirmations,
        "full-issue": describe(run.comparison.scenarioIssued, due),
        final: describe(run.comparison.finalOverdue, due),
      };
      for (const [key, value] of Object.entries(values)) put(column + "-" + key, value);
    }
    id("alternate-prev").disabled = alternatePosition === 0;
    id("alternate-next").disabled = alternatePosition === alternate.timeline.length - 1;
  }

  function setAlternatePosition(next) {
    if (!alternate) return;
    alternatePosition = Math.max(0, Math.min(next, alternate.timeline.length - 1));
    put("alternate-cursor", "Alternate " + stepLabel(alternate, alternatePosition));
    renderCompare();
  }

  function matchPrimaryTime() {
    if (!loaded || !alternate) return;
    const time = loaded.timeline[position].receivedAt;
    const matched = time ? alternate.timeline.findLastIndex(frame => frame.receivedAt && frame.receivedAt <= time) : 0;
    setAlternatePosition(Math.max(0, matched));
  }

  function render() {
    result.hidden = !loaded;
    if (!loaded) return;
    const frame = loaded.timeline[position], due = loaded.cohort.due;
    const last = position === loaded.timeline.length - 1;
    put("base", describe(loaded.comparison.baselineIssued, due));
    put("issue", describe(loaded.comparison.scenarioIssued, due));
    put("final", describe(loaded.comparison.finalOverdue, due));
    put("cursor", stepLabel(loaded, position));
    put("current", frame.currentOverdue == null ? "Waiting for cohort" : describe(frame.currentOverdue, due));
    put("event", describeEvent(frame));
    put("clock", [frame.eventAt && "Event: " + frame.eventAt, frame.receivedAt && "Received: " + frame.receivedAt]
      .filter(Boolean).join(" · "));
    put("frozen", describe(frame.issuedOverdue, due));
    put("integrity", frame.duplicateAttempts + " duplicate attempts ignored · " +
      frame.lateConfirmations + " late confirmations applied");
    id("play").disabled = playing || last;
    id("pause").disabled = !playing;
    id("step").disabled = playing || last;
    share.clear(playing);
    renderCompare();
  }

  function advance() {
    if (!loaded || position >= loaded.timeline.length - 1) return;
    position++;
    if (position === loaded.timeline.length - 1) stop();
    render();
  }

  function schedule() {
    if (!playing) return;
    timer = setTimeout(() => { advance(); schedule(); }, 650 / Number(speed.value));
  }

  function clearRun() {
    request?.abort();
    request = null;
    alternateRequest?.abort();
    alternateRequest = null;
    alternate = null;
    alternateResult.hidden = true;
    id("alternate-load").disabled = false;
    put("alternate-status", "");
    put("alternate-cursor", "");
    stop();
    loaded = null;
    result.hidden = true;
    id("run").disabled = false;
    put("status", "");
  }

  async function fetchSchedule(query, signal) {
    const params = new URLSearchParams();
    for (const key of keys) params.set(key, query[key]);
    const reply = await fetch("/api/replay?" + params.toString(), {
      headers: {"Accept":"application/json"}, signal,
    });
    if (!reply.headers.get("content-type")?.includes("application/json")) {
      throw Error("The Replay Sessions API is unavailable here. The fixed demo above still works.");
    }
    const json = await reply.json();
    if (!reply.ok) throw Error(json.error?.message || "Could not load the replay schedule.");
    if (!Array.isArray(json.timeline) || !json.cohort || !json.comparison ||
        typeof json.version !== "string" || !Number.isInteger(json.settings?.step) ||
        !json.timeline[json.settings.step]) throw Error("The API returned an incomplete schedule.");
    return json;
  }

  async function load(query, expectedVersion) {
    clearRun();
    const ctl = new AbortController();
    request = ctl;
    id("run").disabled = true;
    put("status", "Loading the replay schedule…");
    try {
      const json = await fetchSchedule(query, ctl.signal);
      if (request !== ctl) return;
      if (expectedVersion && expectedVersion !== json.version) {
        throw Error("This checkpoint was made with a different replay version. Load a new session to continue.");
      }
      loaded = json;
      position = json.settings.step;
      const label = stateNames.get(json.settings.state) || json.settings.state;
      put("status", "Loaded " + label + " · " + json.settings.date + " · " +
        json.settings.delay + "h delay · " + json.settings.duplicates + "% duplicate attempts.");
      render();
      return json;
    } catch (error) {
      if (request === ctl) put("status", error.message || "Unable to load the replay. Try again.");
    } finally {
      if (request === ctl) { request = null; id("run").disabled = false; }
    }
  }

  async function loadAlternate() {
    if (!loaded || alternateRequest) return;
    const primary = loaded;
    const ctl = new AbortController();
    alternateRequest = ctl;
    id("alternate-load").disabled = true;
    put("alternate-status", "Loading the alternate replay schedule…");
    try {
      const query = {date: primary.settings.date, state: primary.settings.state,
        delay: id("alternate-delay").value, duplicates: id("alternate-duplicate-rate").value, step: 0};
      const json = await fetchSchedule(query, ctl.signal);
      if (alternateRequest !== ctl || loaded !== primary) return;
      if (json.version !== primary.version || json.sourceFingerprint !== primary.sourceFingerprint ||
          json.settings.date !== primary.settings.date || json.settings.state !== primary.settings.state ||
          json.cohort.due !== primary.cohort.due) {
        throw Error("The alternate run has different cohort data or a different version. Reload the primary run to compare.");
      }
      alternate = json;
      matchPrimaryTime();
      put("alternate-status", "Alternate loaded for the same state and day.");
      return json;
    } catch (error) {
      if (alternateRequest === ctl) {
        put("alternate-status", (error.message || "Unable to load an alternate replay.") +
          (alternate ? " The previous alternate is still shown." : ""));
      }
    } finally {
      if (alternateRequest === ctl) {
        alternateRequest = null;
        id("alternate-load").disabled = false;
      }
    }
  }

  function focusGuide(target, region = null) {
    const element = id(target);
    element.focus({preventScroll: true});
    (region || element).scrollIntoView({block: "nearest", behavior: "instant"});
  }

  function setGuideStage(stage, message = "") {
    for (const step of guideSteps) id("guide-" + step).hidden = step !== stage;
    const statusTarget = stage === "cutoff" ? "guide-cutoff-status" : "guide-status";
    for (const destination of ["guide-status", "guide-cutoff-status"]) {
      const status = destination === statusTarget ? message : "";
      put(destination, status);
      id(destination).hidden = !status;
    }
    id("guide-exit").hidden = !guide;
    id("guide-open").disabled = stage === "starting";
    id("guide-open").textContent = guide ? "Restart walkthrough" : "Start walkthrough";
    if (guide) {
      guide.stage = spotlights[stage] ? stage : "intro";
      page.dataset.walkthroughStage = guide.stage;
    } else {
      delete page.dataset.walkthroughStage;
    }
  }

  function closeGuide(restoreFocus = false) {
    if (!guide) return;
    const target = guide.stage === "cutoff" ? "frozen"
      : guide.stage === "intro" ? "guide-title" : "compare-evidence";
    guide = null;
    setGuideStage(null);
    if (restoreFocus) focusGuide(target);
  }

  async function startGuide() {
    const run = {};
    guide = run;
    setGuideStage("starting", "Loading the Rio walkthrough…");
    focusGuide("guide-title", guideIntro);
    date.value = reviewCase.date;
    updateStates(reviewCase.state);
    delay.value = reviewCase.delay;
    duplicates.value = reviewCase.duplicates;
    id("guide-compare").disabled = false;
    const primary = await load(reviewCase);
    if (guide !== run) return;
    const cutoff = primary?.timeline.findIndex(frame => frame.kind === "issue");
    if (cutoff == null || cutoff < 0) {
      setGuideStage(null, "The Rio sample could not load. Restart the walkthrough to retry.");
      return;
    }
    run.primary = primary;
    position = cutoff;
    render();
    put("guide-cutoff-copy", "At the March 6 cutoff, Rio’s delayed report showed " +
      describe(primary.timeline[cutoff].issuedOverdue, primary.cohort.due) +
      " before late confirmations arrived.");
    setGuideStage("cutoff");
    focusGuide("guide-cutoff-title", spotlights.cutoff);
  }

  async function compareGuide() {
    if (!guide?.primary || guide.primary !== loaded || alternateRequest) return;
    const run = guide;
    id("guide-compare").disabled = true;
    id("alternate-delay").value = 0;
    id("alternate-duplicate-rate").value = 0;
    setGuideStage("cutoff", "Loading the same day with timely confirmations…");
    const timely = await loadAlternate();
    if (guide !== run) return;
    id("guide-compare").disabled = false;
    if (!timely) {
      setGuideStage("cutoff", "The timely run could not load. Select Compare with no delay to retry.");
      return;
    }
    run.timely = timely;
    put("guide-comparison-copy", "At the same cutoff, the timely run showed " +
      describe(timely.comparison.scenarioIssued, timely.cohort.due) + ", versus " +
      loaded.comparison.scenarioIssued + " with the delay. Same day, same orders.");
    setGuideStage("comparison");
    focusGuide("guide-comparison-title", spotlights.comparison);
  }

  function finishGuide() {
    if (!guide?.timely || guide.primary !== loaded || guide.timely !== alternate) return;
    stop();
    position = loaded.timeline.length - 1;
    setAlternatePosition(alternate.timeline.length - 1);
    render();
    const primaryFinal = loaded.comparison.finalOverdue, timelyFinal = alternate.comparison.finalOverdue;
    const finish = primaryFinal === timelyFinal
      ? "Both runs finish at " + describe(primaryFinal, loaded.cohort.due) + "."
      : "The delayed run finishes at " + primaryFinal + " overdue; the timely run finishes at " + timelyFinal + ".";
    put("guide-complete-copy", finish + " The delayed report still shows " +
      loaded.comparison.scenarioIssued + " at the cutoff. The revision doesn’t rewrite the original.");
    setGuideStage("complete");
    focusGuide("guide-complete-title", spotlights.complete);
  }

  id("guide-start").addEventListener("click", event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    startGuide();
  });
  id("guide-open").addEventListener("click", startGuide);
  for (const name of ["guide-exit", "guide-exit-cutoff", "guide-exit-comparison"]) {
    id(name).addEventListener("click", () => closeGuide(true));
  }
  document.addEventListener("keydown", event => {
    if (guide && event.key === "Escape") {
      event.preventDefault();
      closeGuide(true);
    }
  });
  document.addEventListener("focusin", event => {
    if (guide && !spotlights[guide.stage].contains(event.target)) closeGuide();
  });
  id("guide-done").addEventListener("click", () => closeGuide(true));
  id("guide-compare").addEventListener("click", compareGuide);
  id("guide-finish").addEventListener("click", finishGuide);

  id("alternate-form").addEventListener("submit", event => {
    event.preventDefault();
    closeGuide();
    loadAlternate();
  });
  id("alternate-prev").addEventListener("click", () => setAlternatePosition(alternatePosition - 1));
  id("alternate-next").addEventListener("click", () => setAlternatePosition(alternatePosition + 1));
  id("alternate-match").addEventListener("click", matchPrimaryTime);

  date.min = dates[0];
  date.max = dates.at(-1);
  date.value = "2018-03-06";
  updateStates("RJ");
  date.addEventListener("change", () => { closeGuide(); updateStates(state.value); clearRun(); });
  for (const control of [state, delay, duplicates]) control.addEventListener("input", () => { closeGuide(); clearRun(); });
  id("form").addEventListener("submit", event => {
    event.preventDefault();
    closeGuide();
    load({date:date.value,state:state.value,delay:delay.value,duplicates:duplicates.value,step:0});
  });
  id("play").addEventListener("click", () => {
    if (!loaded || playing) return;
    playing = true; render(); schedule();
  });
  id("pause").addEventListener("click", () => { stop(); render(); });
  id("step").addEventListener("click", advance);
  id("reset").addEventListener("click", () => { stop(); position = 0; render(); });
  speed.addEventListener("change", () => {
    if (playing) { clearTimeout(timer); schedule(); }
  });

  const url = new URL(window.location.href);
  if (url.hash === "#replay-sessions" && keys.some(key => url.searchParams.has(key))) {
    const entries = Object.fromEntries(keys.map(key => [key, url.searchParams.get(key)]));
    const rev = url.searchParams.get("rev");
    const valid = keys.every(key => url.searchParams.getAll(key).length === 1) &&
      url.searchParams.getAll("rev").length <= 1 && (!rev || /^[a-zA-Z0-9_-]{1,80}$/.test(rev)) &&
      Object.hasOwn(data, entries.date) && data[entries.date].some(row => row[0] === entries.state) &&
      /^(0|[1-9][0-9]?)$/.test(entries.delay) && Number(entries.delay) <= 24 &&
      /^(0|[1-9][0-9]?|100)$/.test(entries.duplicates) && /^(0|[1-9][0-9]?)$/.test(entries.step);
    if (valid) {
      date.value = entries.date; updateStates(entries.state);
      delay.value = entries.delay; duplicates.value = entries.duplicates;
      load(entries, rev);
    } else put("status", "This checkpoint link is incomplete or invalid. Load a new session to start.");
  }
})();

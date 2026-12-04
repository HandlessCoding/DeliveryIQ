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

  function render() {
    result.hidden = !loaded;
    if (!loaded) return;
    const frame = loaded.timeline[position], due = loaded.cohort.due;
    const last = position === loaded.timeline.length - 1;
    put("base", describe(loaded.comparison.baselineIssued, due));
    put("issue", describe(loaded.comparison.scenarioIssued, due));
    put("final", describe(loaded.comparison.finalOverdue, due));
    put("cursor", "Step " + position + " of " + (loaded.timeline.length - 1) + (last ? " · Complete" : ""));
    put("current", frame.currentOverdue == null ? "Waiting for cohort" : describe(frame.currentOverdue, due));
    put("event", (kindText[frame.kind] || "Replay event processed.") +
      (frame.confirmationCount ? " Confirmations in batch: " + frame.confirmationCount + "." : ""));
    put("clock", [frame.eventAt && "Event: " + frame.eventAt, frame.receivedAt && "Received: " + frame.receivedAt]
      .filter(Boolean).join(" · "));
    put("frozen", describe(frame.issuedOverdue, due));
    put("integrity", frame.duplicateAttempts + " duplicate attempts ignored · " +
      frame.lateConfirmations + " late confirmations applied");
    id("play").disabled = playing || last;
    id("pause").disabled = !playing;
    id("step").disabled = playing || last;
    share.clear(playing);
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
    stop();
    loaded = null;
    result.hidden = true;
    id("run").disabled = false;
    put("status", "");
  }

  async function load(query, expectedVersion) {
    clearRun();
    const ctl = new AbortController();
    request = ctl;
    id("run").disabled = true;
    put("status", "Loading the replay schedule…");
    try {
      const params = new URLSearchParams();
      for (const key of keys) params.set(key, query[key]);
      const reply = await fetch("/api/replay?" + params.toString(), {
        headers: {"Accept":"application/json"}, signal: ctl.signal,
      });
      if (!reply.headers.get("content-type")?.includes("application/json")) {
        throw Error("The Replay Sessions API is unavailable here. The fixed demo above still works.");
      }
      const json = await reply.json();
      if (!reply.ok) throw Error(json.error?.message || "Could not load the replay schedule.");
      if (!Array.isArray(json.timeline) || !json.cohort || !json.comparison ||
          typeof json.version !== "string" || !Number.isInteger(json.settings?.step) ||
          !json.timeline[json.settings.step]) throw Error("The API returned an incomplete schedule.");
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
    } catch (error) {
      if (request === ctl) put("status", error.message || "Unable to load the replay. Try again.");
    } finally {
      if (request === ctl) { request = null; id("run").disabled = false; }
    }
  }

  date.min = dates[0];
  date.max = dates.at(-1);
  date.value = "2018-03-06";
  updateStates("RJ");
  date.addEventListener("change", () => { updateStates(state.value); clearRun(); });
  for (const control of [state, delay, duplicates]) control.addEventListener("input", clearRun);
  id("form").addEventListener("submit", event => {
    event.preventDefault();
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

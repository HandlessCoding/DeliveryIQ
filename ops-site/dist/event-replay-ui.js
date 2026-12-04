(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const mount = $("event-replay"), engine = window.DELIVERY_EVENT_REPLAY;
  if (!mount) return;
  const demo = engine?.build(window.DELIVERY_OPS, window.DELIVERY_LAG);
  if (!demo) {
    $("event-unavailable").hidden = false;
    return;
  }
  const names = new Map([...$("state").options].map(o => [o.value, o.textContent]));
  const name = state => names.get(state) || state;
  const number = new Intl.NumberFormat("en-US");
  const pct = rate => (rate * 100).toFixed(1) + "%";
  const put = (id, value) => { $(id).textContent = value; };
  const clock = at => at.slice(0, 10) + " " + at.slice(11, 19);
  const play = $("event-play"), pause = $("event-pause"), step = $("event-step");
  const speed = $("event-speed"), day = $("event-day");
  let state = engine.start(), timer = null;
  const done = () => state.cursor === demo.events.length;

  for (const value of [demo.original, demo.following]) day.add(new Option(value, value));
  const countText = row => number.format(row.overdue) + " of " + number.format(row.due) + " overdue";
  const queueText = rows => rows.length ? name(rows[0].state) : "None flagged";

  function renderTable(id, rows) {
    $(id).replaceChildren(...rows.map(cells => {
      const tr = document.createElement("tr");
      for (const [i, value] of cells.entries()) {
        const cell = document.createElement(i ? "td" : "th");
        if (!i) cell.scope = "row";
        cell.textContent = value;
        tr.append(cell);
      }
      return tr;
    }));
  }

  function render() {
    const rows = state.cohorts[day.value] || [];
    const evidence = rows.find(row => row.state === demo.state);
    const queue = rows.filter(row => row.flagged).sort(engine.byPriority);
    const editions = state.editions.filter(edition => edition.day === day.value);
    const issued = editions[0]?.rows.find(row => row.state === demo.state);
    const latestArrival = state.log.at(-1);
    play.disabled = step.disabled = timer !== null || done();
    pause.disabled = timer === null;
    put("event-progress", "Arrival " + state.cursor + " of " + demo.events.length +
      (latestArrival ? ". " + latestArrival.detail : ". Ready to replay."));
    put("event-accepted", state.accepted);
    put("event-late", state.late);
    put("event-duplicates", state.duplicates);
    put("event-evidence", evidence ? countText(evidence) : "Waiting for cohort");
    put("event-evidence-meta", evidence
      ? name(demo.state) + " · " + pct(evidence.overdue / evidence.due) + " overdue · " +
        (evidence.flagged ? "alert rule met" : "alert rule not met") : "");
    put("event-queue", evidence ? "Current first priority: " + queueText(queue) + "." : "");
    put("event-frozen", issued ? countText(issued) : "Not yet issued");
    put("event-frozen-meta", issued ? editions[0].id + " · first priority: " + queueText(editions[0].queue) : "");
    renderTable("event-editions", editions.map(edition => {
      const row = edition.rows.find(item => item.state === demo.state);
      return [edition.id, edition.type === "issue" ? "Issued" : "Revised", clock(edition.received),
        row ? countText(row) : "Not available", queueText(edition.queue)];
    }));
    renderTable("event-log", state.log.map(log => [
      clock(log.received), log.day, log.outcome, log.detail,
    ]));
  }

  function tick() {
    state = engine.advance(state, demo);
    if (done()) stop();
    render();
  }

  function stop() {
    if (timer === null) return;
    window.clearInterval(timer);
    timer = null;
  }

  function start() {
    if (timer !== null || done()) return;
    timer = window.setInterval(tick, 1000 / Number(speed.value));
    render();
  }

  play.addEventListener("click", start);
  pause.addEventListener("click", () => { stop(); render(); });
  step.addEventListener("click", tick);
  $("event-reset").addEventListener("click", () => { stop(); state = engine.start(); day.value = demo.original; render(); });
  speed.addEventListener("change", () => {
    if (timer === null) return;
    stop();
    start();
  });
  day.addEventListener("change", render);
  $("event-dashboard").hidden = false;
  render();
})();

(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const data = window.DELIVERY_SCENARIOS;
  const links = window.DELIVERY_CASE_LINK;
  if (!data?.simulated) {
    $("scenario-empty").textContent = "Scenario data could not be loaded.";
    $("scenario-empty").hidden = false;
    return;
  }

  const day = $("scenario-date"), state = $("scenario-state"), delay = $("scenario-delay");
  const briefApi = window.DELIVERY_DECISION_BRIEF;
  const briefButton = $("scenario-brief");
  let currentBrief = null;
  const selection = () => [day.value, state.value, delay.value];
  const share = links?.bindShare("scenario", base => links.build(base, data, selection()));
  const names = new Map([...$("state").options].map(o => [o.value, o.textContent]));
  const stateName = (code) => names.get(code) || code || "No state flagged";
  const states = [...new Set(Object.values(data.days).flatMap(Object.keys))];
  const count = new Intl.NumberFormat("en-US");
  const pct = (v) => v === null ? "Not enough data" : (100 * v).toFixed(1) + "%";
  const rank = (n, comparable) => comparable ? n === null ? "Not flagged" : "#" + n + " in queue" : "Not evaluated";
  const put = (id, value) => { $(id).textContent = value; };

  for (const s of states.sort((a, b) => stateName(a).localeCompare(stateName(b)))) {
    state.add(new Option(stateName(s), s));
  }
  for (const h of data.hours) delay.add(new Option(h + " hours", h));
  day.min = data.start;
  day.max = data.end;

  function compareDelays() {
    const summaries = data.hours.map(hours => [hours, data.stats[hours]]);
    const max = Math.max(1, ...summaries.map(([, summary]) => summary.top_priority_changed));
    const bars = $("scenario-bars");
    for (const [hours, summary] of summaries) {
      const changes = summary.top_priority_changed;
      const item = document.createElement("li");
      const label = document.createElement("span");
      const track = document.createElement("span");
      const fill = document.createElement("span");
      const value = document.createElement("span");
      label.textContent = hours + " hours";
      track.className = "scenario-bar-track";
      track.setAttribute("aria-hidden", "true");
      fill.style.width = (100 * changes / max) + "%";
      track.append(fill);
      value.textContent = count.format(changes) + " of " + count.format(summary.comparable);
      item.append(label, track, value);
      bars.append(item);
    }
    $("scenario-compare").hidden = false;
  }

  function impact() {
    const summary = data.stats[delay.value];
    const lines = $("scenario-impact");
    lines.replaceChildren();
    for (const [label, value] of [
      ["Comparable state-days", summary.comparable],
      ["Newly qualified for the queue", summary.crossed_threshold],
      ["Different queue position", summary.rank_changed],
      ["Different top priority", summary.top_priority_changed],
    ]) {
      const tr = document.createElement("tr");
      const a = document.createElement("th");
      const b = document.createElement("td");
      a.scope = "row";
      a.textContent = label;
      b.textContent = count.format(value);
      tr.append(a, b);
      lines.append(tr);
    }
  }

  function render() {
    impact();
    const detail = data.days[day.value]?.[state.value];
    share?.clear(!detail);
    currentBrief = briefApi?.model(data, selection(), stateName) ?? null;
    briefButton.disabled = !currentBrief || !links;
    $("scenario-result").hidden = !detail;
    $("scenario-empty").hidden = !!detail;
    if (!detail) {
      put("scenario-empty", data.days[day.value]
        ? "No orders were due for that state in this day’s replay window. Your selection is unchanged."
        : "Choose a date from " + data.start + " through " + data.end + ".");
      put("scenario-status", $("scenario-empty").textContent);
      return;
    }

    const [due, overdue, pre, post, baseline, comparable, observedRank, observedTop, experiments] = detail;
    const [hidden, hiddenPost, issuedRank, issuedTop] = experiments[data.hours.indexOf(Number(delay.value))];
    const issued = overdue + hidden;
    const baseText = comparable ? pct(baseline) + " from prior weeks" : "Insufficient comparison volume";

    put("scenario-issued", count.format(issued) + " of " + count.format(due) + " overdue");
    put("scenario-revised", count.format(overdue) + " of " + count.format(due) + " overdue");
    put("scenario-issued-details", pct(issued / due) + " overdue · " + rank(issuedRank, comparable));
    put("scenario-revised-details", pct(overdue / due) + " overdue · " + rank(observedRank, comparable));
    put("scenario-issued-stage", (pre + hidden - hiddenPost) + " before handoff · " + (post + hiddenPost) + " after handoff");
    put("scenario-revised-stage", pre + " before handoff · " + post + " after handoff");
    put("scenario-delta", count.format(hidden) + " confirmations move past the cutoff. Baseline: " + baseText + ".");
    put("scenario-priority", "Top investigation: " + stateName(issuedTop) + " at the simulated cutoff; " +
      stateName(observedTop) + " after confirmations are included.");
    put("scenario-status", stateName(state.value) + ", " + day.value + ": " +
      issued + " overdue with the simulated delay, " + overdue + " after confirmations are included.");
  }

  function reset() {
    [day.value, state.value, delay.value] = data.example.map(String);
    render();
  }

  for (const control of [day, state, delay]) control.addEventListener("change", render);
  $("scenario-example").addEventListener("click", reset);
  briefButton.addEventListener("click", () => {
    const address = links?.build(links.canonical(), data, selection());
    if (!currentBrief || !address) return;
    const content = briefApi.html(currentBrief, address);
    const url = URL.createObjectURL(new Blob([content], {type: "text/html;charset=utf-8"}));
    const download = document.createElement("a");
    download.href = url;
    download.download = "deliveryiq-brief-" + [currentBrief.date, currentBrief.state, currentBrief.delay + "h"].join("-") + ".html";
    document.body.append(download);
    download.click();
    download.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  });
  compareDelays();
  const incoming = links?.parse(window.location.href, data);
  if (incoming?.selection) {
    [day.value, state.value, delay.value] = incoming.selection;
    render();
  } else {
    reset();
    if (incoming?.invalid) share.message("That case link could not be opened. Showing the starting case.");
  }
})();
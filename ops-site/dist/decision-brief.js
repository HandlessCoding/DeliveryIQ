(() => {
  "use strict";
  const escapes = {"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"};
  const esc = value => String(value).replace(/[&<>"']/g, char => escapes[char]);
  const pct = rate => (100 * rate).toFixed(1) + "%";
  const rankLabel = (n, comparable) => !comparable ? "Not evaluated" : n == null ? "Not flagged" : "#" + n + " in queue";

  function model(data, selection, name) {
    const [date, state, delay] = selection;
    if (!Object.hasOwn(data.days, date) || !Object.hasOwn(data.days[date], state)) return null;
    const i = data.hours.map(String).indexOf(delay);
    if (i < 0) return null;
    const [due, overdue, pre, post, baseline, comparable, correctedRank, correctedTop, variants] = data.days[date][state];
    const [hidden, hiddenPost, delayedRank, delayedTop] = variants[i];
    const counts = [overdue + hidden, overdue];
    const rateRow = counts.map(count => pct(count / due));
    const stateName = name(state);
    const top = [delayedTop, correctedTop].map(code => code ? name(code) : "None");
    const next = !comparable
      ? "Verify the comparison volume before escalating this destination."
      : delayedTop !== correctedTop
        ? "Reconcile the missing confirmations before assigning the first investigation slot."
        : "Reconcile the confirmations using the current queue order; this simulation does not change the top priority.";
    return {date, state, delay, stateName, due, hidden, counts, rateRow, top, next,
      ranks:[rankLabel(delayedRank, comparable), rankLabel(correctedRank, comparable)],
      stages:[[pre + hidden - hiddenPost, post + hiddenPost], [pre, post]],
      baseline:comparable ? pct(baseline) : "Insufficient comparison volume"};
  }

  function html(report, href) {
    const rows = [
      ["Overdue orders", ...report.counts.map(n => n + " of " + report.due)],
      ["Overdue rate", ...report.rateRow], ["Selected state’s queue rank", ...report.ranks],
      ["Top investigation priority", ...report.top],
      ["Overdue before / after handoff", ...report.stages.map(([a,b]) => a + " / " + b)],
    ];
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>DeliveryIQ decision brief</title><style>
@page{size:A4;margin:16mm}*{box-sizing:border-box}body{max-width:700px;margin:1.5rem auto;padding:0 1rem;color:#172f38;font:15px/1.42 system-ui,sans-serif}h1{font-size:1.7rem;margin:.2rem 0}h2{font-size:1rem;margin:1rem 0 .3rem}p{margin:.3rem 0}.tag{font-weight:700;color:#075b4d;text-transform:uppercase;letter-spacing:.05em}.scroll{overflow:auto}table{width:100%;border-collapse:collapse;margin:.4rem 0}th,td{padding:.45em;text-align:left;vertical-align:top;border-bottom:1px solid #c9d7d9}a{color:#075b4d;overflow-wrap:anywhere}@media print{body{margin:0;padding:0;color:#000}table,tr{break-inside:avoid}}
</style></head><body><main><p class="tag">DeliveryIQ · Simulated scenario</p>
<h1>Investigation decision brief</h1><p><strong>${esc(report.stateName)} · ${esc(report.date)} · ${esc(report.delay)}-hour delay</strong></p>
<p>${esc(report.hidden)} confirmations fall after the simulated cutoff. Reference overdue rate: ${esc(report.baseline)}.</p>
<div class="scroll"><table><thead><tr><th scope="col">Evidence</th><th scope="col">Simulated cutoff</th><th scope="col">Confirmations included</th></tr></thead><tbody>
${rows.map(([label,a,b]) => `<tr><th scope="row">${esc(label)}</th><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join("\n")}
</tbody></table></div><h2>Suggested next check</h2><p>${esc(report.next)}</p>
<h2>Limitations</h2><p>Historical Olist data with a synthetic delay applied to one state-day. The source does not record actual confirmation arrival times. Rank is calculated before notification cooldown. Stage counts do not establish a root cause.</p>
<p><a href="${esc(href)}">Open this exact case in DeliveryIQ</a> · Use your browser’s Print menu to save as PDF.</p>
</main></body></html>`;
  }

  window.DELIVERY_DECISION_BRIEF = {model, html};
})();

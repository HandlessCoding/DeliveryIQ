(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const model = window.DELIVERY_INCIDENTS;
  if (!model || !$("incidents")) return;

  const put = (id, value) => { $(id).textContent = value; };
  const options = new Map([...($("state")?.options || [])].map(option => [option.value, option.textContent]));
  const stateName = state => options.get(state) || state;
  const count = new Intl.NumberFormat("en-US");
  const rate = value => Number.isFinite(value) ? (value * 100).toFixed(1) + "%" : "unavailable";
  const picker = $("incident-case");
  const alerts = model.extractAlerts(window.DELIVERY_OPS?.daily);
  const byId = new Map(alerts.map(alert => [alert.id, alert]));
  const ids = new Set(byId.keys());

  const dayLabel = new Intl.DateTimeFormat("en", {dateStyle: "medium", timeZone: "UTC"});
  const eventTime = new Intl.DateTimeFormat("en", {dateStyle: "medium", timeStyle: "short", timeZone: "UTC"});
  const dateLabel = day => dayLabel.format(new Date(day + "T00:00:00Z"));
  const issueCopy = {
    corrupt: "Saved activity is unreadable. It was left untouched. This workbench is read-only.",
    unavailable: "Browser storage is unavailable. This workbench is read-only; nothing will be saved.",
  };
  let storage;
  try { storage = window.localStorage; } catch { /* Browser privacy settings can block storage. */ }
  let state = model.readStorage(storage);
  let current = null;
  let pending = false;

  for (const alert of alerts) picker.add(new Option(dateLabel(alert.day) + " · " + stateName(alert.state), alert.id));

  function activity(e) {
    const line = document.createElement("li");
    const when = document.createElement("time");
    when.dateTime = e.at;
    when.textContent = eventTime.format(new Date(e.at)) + " UTC";
    line.append(when, document.createTextNode(" · "));
    if (e.action === "close") {
      const quote = document.createElement("p");
      quote.textContent = e.note;
      line.append(document.createTextNode(e.analyst + " recorded " + model.DECISIONS[e.decision] + "."), quote);
    } else {
      line.append(document.createTextNode(e.action === "claim"
        ? "Claimed by " + e.analyst + "."
        : "Reassigned to " + e.analyst + "."));
    }
    return line;
  }

  function render() {
    const alert = byId.get(picker.value);
    $("incident-storage").hidden = !state.issue && !!alert;
    put("incident-storage", state.issue ? issueCopy[state.issue] : alert ? "" : "No issued historical alerts are available.");
    $("incident-detail").hidden = !alert;
    if (!alert) {
      picker.disabled = true;
      return;
    }

    current = model.incidentFrom(state.state.cases[alert.id] || []);
    put("incident-case-title", stateName(alert.state) + " · " + dateLabel(alert.day));
    const excess = Number.isFinite(alert.excess)
      ? (alert.excess >= 0 ? "+" : "") + alert.excess.toFixed(1) + " estimated excess."
      : "Excess estimate unavailable.";
    put("incident-evidence", "Issued historical alert: " + count.format(alert.overdue) + " of " +
      count.format(alert.due) + " recently due orders overdue (" + rate(alert.overdue / alert.due) +
      "). Baseline " + rate(alert.baseline) + ". " + excess);
    put("incident-stage", count.format(alert.pre) + " overdue before recorded handoff; " +
      count.format(alert.post) + " after. " + (alert.advice || "Stage counts do not establish root cause."));
    put("incident-case-status", state.issue ? "Saved case status unavailable" : current.status === "resolved"
      ? "Resolved by " + current.assignee + " · " + model.DECISIONS[current.decision]
      : current.status === "claimed" ? "Claimed by " + current.assignee : "Unclaimed");
    const readOnly = !!state.issue;
    $("incident-assignment").hidden = readOnly || current.status === "resolved";
    $("incident-resolution").hidden = readOnly || current.status !== "claimed";
    put("incident-claim", current.status === "claimed" ? "Reassign alert" : "Claim alert");
    const history = current.events.map(activity);
    if (!history.length) {
      const hint = document.createElement("li");
      hint.textContent = state.issue ? "Saved activity is not available." : "No analyst activity yet.";
      history.push(hint);
    }
    $("incident-history").replaceChildren(...history);
  }

  function resetForms() {
    $("incident-assignment").reset();
    $("incident-resolution").reset();
    put("incident-feedback", "");
  }

  function select(id) {
    if (!byId.has(id)) return false;
    picker.value = id;
    resetForms();
    render();
    return true;
  }

  async function save(command, message) {
    if (!current || state.issue || pending) return;
    const id = picker.value;
    pending = true;
    try {
      // When available, serialize writes across tabs on this origin. The model
      // still rereads the latest record before saving on browsers without locks.
      const write = () => model.record(storage, ids, id, command, new Date().toISOString());
      if (navigator.locks) await navigator.locks.request(model.KEY, write);
      else write();
      state = model.readStorage(storage);
      if (picker.value === id) {
        resetForms();
        render();
        put("incident-feedback", message);
        $("incident-case-status").focus();
      } else render();
    } catch (err) {
      state = model.readStorage(storage);
      render();
      if (picker.value === id) put("incident-feedback", err.message);
    } finally {
      pending = false;
    }
  }

  picker.addEventListener("change", () => { resetForms(); render(); });
  $("incident-assignment").addEventListener("submit", event => {
    event.preventDefault();
    if (!current) return;
    const action = current.status === "open" ? "claim" : "assign";
    save({action, analyst: $("incident-analyst").value}, action === "claim" ? "Alert claimed." : "Alert reassigned.");
  });
  $("incident-resolution").addEventListener("submit", event => {
    event.preventDefault();
    if (!current) return;
    save({action:"close", analyst:current.assignee, decision:$("incident-disposition").value,
      note:$("incident-note").value}, "Decision recorded.");
  });
  document.addEventListener("deliveryiq:triage", event => {
    const {date, state: code} = event.detail || {};
    if (select("olist-issued:" + date + ":" + code)) picker.focus();
  });
  window.addEventListener("storage", event => {
    if (event.storageArea === storage && (event.key === model.KEY || event.key === null)) {
      const oldAssignee = current?.assignee;
      state = model.readStorage(storage);
      render();
      if (current?.assignee !== oldAssignee) resetForms();
      put("incident-feedback", "Workbench refreshed after a change in another tab.");
    }
  });
  const preferred = "olist-issued:" + (window.DELIVERY_OPS?.focus || []).join(":");
  if (!select(preferred)) render();
})();

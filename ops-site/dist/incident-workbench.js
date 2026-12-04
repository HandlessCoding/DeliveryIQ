(() => {
  "use strict";
  const KEY = "deliveryiq.incident-workbench.v1";
  const VERSION = 1;
  const ALIAS_LIMIT = 40;
  const NOTE_LIMIT = 500;
  const HISTORY_LIMIT = 40;
  const DECISIONS = Object.freeze({
    investigate: "Investigate", monitor: "Monitor", dismiss: "Dismiss"
  });
  const own = (object, key) => Object.hasOwn(object, key);
  const validId = id => /^olist-issued:\d{4}-\d{2}-\d{2}:[A-Z]{2}$/.test(id);
  const object = x => x !== null && typeof x === "object" && !Array.isArray(x);
  const exact = (x, keys) => object(x) && Object.keys(x).length === keys.length && keys.every(k => own(x, k));
  const bounded = (s, max) => {
    if (typeof s !== "string") return null;
    const trimmed = s.trim();
    return trimmed.length > 0 && trimmed.length <= max ? trimmed : null;
  };
  const validTime = at => typeof at === "string" && /^\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d\.\d{3}Z$/.test(at) &&
    Number.isFinite(Date.parse(at)) && new Date(at).toISOString() === at;
  const empty = () => ({version: VERSION, cases: Object.create(null)});

  function extractAlerts(daily) {
    const alerts = [];
    for (const [day, rows] of Object.entries(daily || {})) {
      for (const row of rows) {
        const [state, due, overdue, pre, post, baseline, excess, , issued, advice] = row;
        const id = "olist-issued:" + day + ":" + state;
        if (issued !== true || !validId(id)) continue;
        alerts.push(Object.freeze({id, day, state, due, overdue, pre, post, baseline, excess, advice}));
      }
    }
    return Object.freeze(alerts.sort((a, b) => a.day.localeCompare(b.day) || a.state.localeCompare(b.state)));
  }

  function incidentFrom(events) {
    let assignee = null, decision = null;
    for (const e of events) {
      if (e.action === "close") decision = e.decision;
      else assignee = e.analyst;
    }
    return {status: decision ? "resolved" : assignee ? "claimed" : "open", assignee, decision, events};
  }

  function validHistory(events) {
    if (!Array.isArray(events) || !events.length || events.length > HISTORY_LIMIT) return false;
    let analyst = null, closed = false, prior = "";
    for (const e of events) {
      if (!object(e) || closed || !validTime(e.at) || e.at < prior) return false;
      prior = e.at;
      if (e.action === "claim" || e.action === "assign") {
        if (!exact(e, ["action", "analyst", "at"]) || typeof e.analyst !== "string" || bounded(e.analyst, ALIAS_LIMIT) !== e.analyst ||
            (e.action === "claim" ? analyst !== null : analyst === null || analyst === e.analyst)) return false;
        analyst = e.analyst;
      } else if (e.action === "close") {
        if (!exact(e, ["action", "analyst", "at", "decision", "note"]) || analyst === null || analyst !== e.analyst ||
            !own(DECISIONS, e.decision) || typeof e.note !== "string" || bounded(e.note, NOTE_LIMIT) !== e.note) return false;
        closed = true;
      } else return false;
    }
    return true;
  }

  function readStorage(storage) {
    try {
      const raw = storage.getItem(KEY);
      if (raw === null) return {state: empty(), issue: null};
      const state = JSON.parse(raw);
      if (!exact(state, ["version", "cases"]) || state.version !== VERSION || !object(state.cases) ||
          !Object.entries(state.cases).every(([id, events]) => validId(id) && validHistory(events))) {
        return {state: empty(), issue: "corrupt"};
      }
      // The null-prototype lookup also prevents accidental inherited properties.
      return {state: {version: VERSION, cases: Object.assign(Object.create(null), state.cases)}, issue: null};
    } catch (err) {
      return {state: empty(), issue: err instanceof SyntaxError ? "corrupt" : "unavailable"};
    }
  }

  function append(state, id, command, at) {
    if (!validId(id) || !validTime(at)) throw new Error("The selected alert could not be updated.");
    const history = state.cases[id] || [];
    const item = incidentFrom(history);
    if (history.length >= HISTORY_LIMIT) throw new Error("This case has reached its history limit.");
    const timestamp = history.length && at < history.at(-1).at ? history.at(-1).at : at;
    let event;
    if (command.action === "claim" || command.action === "assign") {
      const analyst = bounded(command.analyst, ALIAS_LIMIT);
      if (!analyst) throw new Error("Enter an analyst alias of 1–40 characters.");
      if ((command.action === "claim" && item.status !== "open") ||
          (command.action === "assign" && item.status !== "claimed")) {
        throw new Error("This alert’s assignment changed. Review the current state and try again.");
      }
      if (item.assignee === analyst) throw new Error("This alert is already assigned to that alias.");
      if (history.length >= HISTORY_LIMIT - 1) throw new Error("The last history slot is reserved for the decision.");
      event = {action: command.action, at: timestamp, analyst};
    } else if (command.action === "close") {
      if (item.status !== "claimed" || item.assignee !== command.analyst) {
        throw new Error("The current assignee must claim the alert before a decision can be recorded.");
      }
      const note = bounded(command.note, NOTE_LIMIT);
      if (!own(DECISIONS, command.decision) || !note) {
        throw new Error("Choose a disposition and enter a decision note of 1–500 characters.");
      }
      event = {action: "close", at: timestamp, analyst: item.assignee, decision: command.decision, note};
    } else throw new Error("Unknown incident action.");

    const cases = Object.assign(Object.create(null), state.cases, {[id]: [...history, event]});
    return {version: VERSION, cases};
  }

  function record(storage, ids, id, command, at) {
    if (!ids.has(id)) throw new Error("Only published historical alerts can be updated.");
    const current = readStorage(storage);
    if (current.issue) throw new Error("Browser storage is not writable. No decision was saved.");
    const changed = append(current.state, id, command, at);
    try {
      storage.setItem(KEY, JSON.stringify(changed));
    } catch {
      throw new Error("The browser could not save the update. Nothing was recorded.");
    }
    return changed;
  }

  window.DELIVERY_INCIDENTS = {KEY, DECISIONS, extractAlerts, incidentFrom, readStorage, append, record};
})();

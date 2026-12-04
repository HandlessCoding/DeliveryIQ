(() => {
  "use strict";

  const finite = value => Number.isFinite(value);
  const validDay = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
  const validState = value => typeof value === "string" && /^[A-Z]{2}$/.test(value);
  const validCount = value => Number.isSafeInteger(value) && value >= 0;
  const byPriority = (a, b) => b.excess - a.excess || a.state.localeCompare(b.state);
  const validClock = value => typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value) &&
    finite(Date.parse(value)) && new Date(value).toISOString().replace(".000Z", "Z") === value;

  function historical(row) {
    const [state, due, overdue, pre, post, baseline, excess, flagged] = row;
    return {state, due, overdue, pre, post, baseline, excess, flagged};
  }

  function adjustment(row, overdue, post, rule) {
    const excess = overdue - row.due * row.baseline;
    return {...row, overdue, post, excess,
      flagged: overdue / row.due - row.baseline >= rule.threshold && excess >= rule.min_excess};
  }

  function build(ops, lag) {
    if (!lag?.simulated || !ops?.daily) return null;
    const original = lag.issued.operating_day, following = lag.current.operating_day, state = lag.state;
    const count = lag.delayed_scans, rule = ops.evaluation?.relative?.holdout?.rule;
    if (!validDay(original) || !validDay(following) || !validState(state) || !validCount(count) ||
        count <= 0 || following <= original || !finite(rule?.threshold) || !finite(rule?.min_excess)) return null;
    const rows = ops.daily[original]?.map(historical), next = ops.daily[following]?.map(historical);
    const recorded = rows?.find(row => row.state === state);
    if (!recorded || !next?.length || !finite(recorded.baseline) ||
        recorded.overdue + count !== lag.issued.overdue || recorded.post + count !== lag.issued.post_handoff ||
        recorded.overdue !== lag.revised.overdue) return null;
    const originalRows = rows.map(row => row.state === state
      ? adjustment(row, row.overdue + count, row.post + count, rule) : row);

    const at = (day, time) => day + "T" + time + "Z";
    const event = (id, type, day, received, fields = {}) => ({id, type, day, received, ...fields});
    const initial = event("cohort-first", "cohort", original, at(original, "23:50:00"), {rows: originalRows});
    const nextCohort = event("cohort-next", "cohort", following, at(following, "23:30:00"), {rows: next});
    const first = Math.ceil(count / 2), second = count - first;
    const late = event("receipt-first", "receipt", original, at(following, "08:30:00"), {
      state, count: first, occurred: at(original, "20:00:00"),
    });
    const rest = event("receipt-final", "receipt", original, at(following, "18:30:00"), {
      state, count: second, occurred: at(original, "21:00:00"),
    });
    const events = [
      initial,
      event("issue-first", "issue", original, at(original, "23:59:59")),
      {...initial, received: at(following, "08:00:00")},
      late,
      {...late, received: at(following, "08:35:00")},
      event("revise-first", "revise", original, at(following, "09:00:00")),
    ];
    if (second) events.push(rest, event("revise-final", "revise", original, at(following, "19:00:00")));
    events.push(nextCohort, event("issue-next", "issue", following, at(following, "23:59:59")));
    return {events, state, original, following, rule};
  }

  function start() {
    return {cursor: 0, received: null, cohorts: {}, seen: {}, editions: [], log: [],
      accepted: 0, late: 0, duplicates: 0, conflicts: 0};
  }

  // Received-at identifies the delivery attempt, not the event's content.
  function fingerprint(event) {
    const {received, ...payload} = event;
    function canonical(value) {
      if (Array.isArray(value)) return value.map(canonical);
      if (value && typeof value === "object") {
        return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
      }
      return value;
    }
    return JSON.stringify(canonical(payload));
  }

  function apply(previous, event, rule) {
    const {id, type, day, received} = event;
    if (!id || typeof id !== "string" || !validDay(day) || !validClock(received) ||
        (previous.received !== null && received < previous.received)) {
      throw new Error("Invalid replay delivery order or event identifier.");
    }
    const state = {...previous, received, cursor: previous.cursor + 1};
    const stamp = fingerprint(event);
    function finish(outcome, detail) {
      state.log = [...previous.log, {id, type, day, received, outcome, detail}];
      return state;
    }
    if (Object.hasOwn(previous.seen, id)) {
      const same = previous.seen[id] === stamp;
      if (same) state.duplicates++;
      else state.conflicts++;
      return finish(same ? "duplicate" : "conflict",
        same ? "Duplicate ignored; no evidence or edition changed." : "Conflicting delivery ignored; the first accepted payload stands.");
    }

    const existing = previous.cohorts[day];
    const editions = previous.editions.filter(edition => edition.day === day);
    let detail;
    if (type === "cohort") {
      if (existing || !Array.isArray(event.rows) || !event.rows.length ||
          new Set(event.rows.map(row => row.state)).size !== event.rows.length ||
          event.rows.some(row => !validState(row.state) || !validCount(row.due) || !row.due ||
            ![row.pre,row.post,row.overdue].every(validCount) || row.pre + row.post !== row.overdue ||
            row.overdue > row.due || (row.flagged && !finite(row.excess)))) {
        throw new Error("Invalid or overlapping operating-day cohort.");
      }
      const copy = event.rows.map(row => Object.freeze({...row}));
      state.cohorts = {...previous.cohorts, [day]: Object.freeze(copy)};
      detail = "Loaded " + copy.length + " state aggregates for the operating day.";
    } else if (type === "receipt") {
      const row = existing?.find(row => row.state === event.state);
      if (!row || !finite(row.baseline) || !validCount(event.count) || !event.count || event.count > row.post ||
          !validClock(event.occurred) || event.occurred.slice(0,10) !== day || event.occurred > received) {
        throw new Error("Invalid delivery receipt batch.");
      }
      const replacement = adjustment(row, row.overdue - event.count, row.post - event.count, rule);
      state.cohorts = {...previous.cohorts, [day]: Object.freeze(existing.map(item =>
        item.state === event.state ? Object.freeze(replacement) : item))};
      if (editions.length) state.late += event.count;
      detail = event.count + " confirmations accepted for " + event.state + " (simulated event time " +
        event.occurred.slice(0, 10) + " " + event.occurred.slice(11, 19) + " UTC); " +
        replacement.overdue + " still overdue.";
    } else if (type === "issue" || type === "revise") {
      if (!existing || (type === "issue" ? editions.length !== 0 : editions.length === 0)) {
        throw new Error("Edition requires the correct operating-day state.");
      }
      if (type === "revise" && existing === editions.at(-1).rows) {
        throw new Error("Revision requires evidence received since the previous edition.");
      }
      const queue = Object.freeze(existing.filter(row => row.flagged).sort(byPriority));
      const edition = Object.freeze({id: day + ":v" + (editions.length + 1), day, received,
        type, rows: existing, queue});
      state.editions = Object.freeze([...previous.editions, edition]);
      detail = (type === "issue" ? "Published " : "Saved revision ") + edition.id + ".";
    } else {
      throw new Error("Unknown replay event type.");
    }
    state.seen = {...previous.seen, [id]: stamp};
    state.accepted++;
    return finish("accepted", detail);
  }

  function advance(state, demo, amount = 1) {
    if (!Number.isSafeInteger(amount) || amount < 1) throw new Error("Invalid replay step.");
    let current = state;
    for (const event of demo.events.slice(state.cursor, state.cursor + amount)) {
      current = apply(current, event, demo.rule);
    }
    return current;
  }

  window.DELIVERY_EVENT_REPLAY = {build, start, apply, advance, byPriority};
})();

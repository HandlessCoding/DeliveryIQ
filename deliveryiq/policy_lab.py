"""Replay frozen alert rules under a daily cap using public aggregates."""
from collections import defaultdict
from dataclasses import replace
from datetime import date, timedelta
from statistics import median

from deliveryiq.alerts import BASELINE_LAGS, COOLDOWN, HOLDOUT, SHAPES, Rule, features

# The public snapshot starts in January. Earlier references are not exported.
WARMUP = HOLDOUT[0] + timedelta(days=max(BASELINE_LAGS))
START = date(2018, 2, 1)
END = HOLDOUT[1]
CAPS = (1, 2, 3, None)
CHALLENGE_DAYS = (date(2018, 3, 6), date(2018, 3, 7), date(2018, 5, 17))


def queue_key(feature):
    return (-feature.excess, feature.state)


def dispatch(days, rule, cap, overlay=None):
    """Send at most cap qualified notifications daily, ranked by excess.

    A candidate skipped for capacity can compete again the next day; only
    dispatched notifications start cooldown. Each run has fresh state.
    """
    if cap is not None and cap < 1:
        raise ValueError("Investigation cap must be positive.")
    last = {}
    sent = set()
    for day, rows in sorted(days.items()):
        candidates = []
        for base in rows:
            f = overlay.get((day, base.state), base) if overlay else base
            prior = last.get(f.state)
            if rule.flags(f) and (prior is None or (day - prior).days >= COOLDOWN):
                candidates.append(f)
        for f in sorted(candidates, key=queue_key)[:cap]:
            last[f.state] = day
            sent.add((day, f.state))
    return sent


def evaluate(days, lookup, planted, rule, cap):
    clean = dispatch(days, rule, cap)
    results = {}
    by_day = defaultdict(int)
    for day, _ in clean:
        if START <= day <= END:
            by_day[day] += 1
    for onset, state, shape in planted:
        overlay = {}
        deadline = onset + timedelta(days=4)
        for i, rate in enumerate(SHAPES[shape]):
            day = onset + timedelta(days=i)
            f = lookup[day, state]
            extra = min(f.due - f.overdue, round(f.due * rate))
            overlay[day, state] = replace(f, overdue=f.overdue + extra, post=f.post + extra)
        window = {d: rows for d, rows in days.items() if d <= deadline}
        changed = dispatch(window, rule, cap, overlay)
        clean_first = min((d for d, s in clean if s == state and onset <= d <= deadline), default=None)
        shifted = min((d for d, s in changed if s == state and onset <= d <= deadline), default=None)
        results[f"{onset}/{state}/{shape}"] = (
            (shifted - onset).days if shifted is not None and (clean_first is None or shifted < clean_first) else None
        )
    detected = [delay for delay in results.values() if delay is not None]
    alerts = sum(by_day.values())
    return dict(alerts=alerts, per_week=round(alerts * 7 / ((END - START).days + 1), 2),
                peak_day=max(by_day.values(), default=0), detected=len(detected),
                median_days=median(detected) if detected else None, cases=results)


def make_lab(snapshot):
    rows = [(date.fromisoformat(d), *r[:5]) for d, states in snapshot["daily"].items() for r in states]
    fs = features(rows)
    days = defaultdict(list)
    lookup = {}
    for f in fs:
        if WARMUP <= f.day <= END:
            days[f.day].append(f)
            lookup[f.day, f.state] = f
    rules = {key: Rule(**snapshot["evaluation"][key]["holdout"]["rule"]) for key in ("relative", "fixed")}
    planted = []
    for row in snapshot["evaluation"]["relative"]["holdout"]["scenarios"]:
        onset = date.fromisoformat(row["start"])
        if START <= onset and onset + timedelta(days=4) <= END:
            planted.append((onset, row["state"], row["shape"]))
    budgets = {
        str(cap) if cap is not None else "all":
            {name: evaluate(days, lookup, planted, rule, cap) for name, rule in rules.items()}
        for cap in CAPS
    }
    challenges = []
    for day in CHALLENGE_DAYS:
        top = next(iter(sorted((f for f in days[day] if rules["relative"].flags(f)), key=queue_key)), None)
        picks = sorted((f for f in days[day] if f.comparable), key=queue_key)
        after = day + timedelta(days=7)
        challenges.append(dict(day=str(day), later=str(after), recommended=top.state if top else None,
            options=[dict(state=f.state,due=f.due,overdue=f.overdue,baseline=f.baseline,excess=f.excess,
                          later_due=g.due if (g := lookup.get((after, f.state))) else None,
                          later_overdue=g.overdue if g else None) for f in picks]))
    return dict(start=str(START), end=str(END), warmup=str(WARMUP), planted=len(planted),
                cases=[(str(d), s, shape) for d, s, shape in planted], budgets=budgets,
                challenges=challenges)

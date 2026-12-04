"""Evaluate independent state/day receipt-delay counterfactuals."""
import argparse
from collections import defaultdict
from dataclasses import replace
from datetime import date
import json
import os
from pathlib import Path

import psycopg

from deliveryiq.alerts import HOLDOUT, Rule, features, fit_and_evaluate

ROOT = Path(__file__).resolve().parents[1]
HOURS = (6, 12, 24)


def delay_profiles(conn, start, end):
    """Return only nonzero delivery confirmations hidden by each delay."""
    return conn.execute(
        (ROOT / "sql/scenario_delay_profiles.sql").read_text(),
        {"start": start, "end": end},
    ).fetchall()


def simulate_state_day(row, delayed, delayed_post):
    """Change receipt timing, not event time, due count, or reference windows."""
    if not 0 <= delayed_post <= delayed <= row.due - row.overdue:
        raise ValueError("Hidden confirmations exceed the eligible delivered cohort.")
    return replace(
        row,
        overdue=row.overdue + delayed,
        pre=row.pre + delayed - delayed_post,
        post=row.post + delayed_post,
    )


def queue_key(f):
    return (-f.excess, f.state)


def scenario_summary(rows, profiles, rule, start, end):
    """Score each delay separately with all other states left as observed."""
    if start > end:
        raise ValueError("Invalid scenario date range.")
    days = defaultdict(list)
    for f in rows:
        if start <= f.day <= end:
            days[f.day].append(f)
    profile_index = {(day, state, hours): (hidden, post)
                     for day, state, hours, hidden, post in profiles}
    if len(profile_index) != len(profiles):
        raise ValueError("Duplicate delay profile.")
    stats = {
        h: dict(comparable=0, changed_counts=0, crossed_threshold=0,
                top_priority_changed=0, rank_changed=0) for h in HOURS
    }
    records = {}
    example = None
    for day, states in sorted(days.items()):
        observed_queue = sorted((f for f in states if rule.flags(f)), key=queue_key)
        observed_top = observed_queue[0].state if observed_queue else None
        corrected_rank = {f.state: i for i, f in enumerate(observed_queue, 1)}
        results = {}
        for f in sorted(states, key=lambda x: x.state):
            tests = []
            real_rank = corrected_rank.get(f.state)
            for h in HOURS:
                hidden, post = profile_index.get((day, f.state, h), (0, 0))
                issued = simulate_state_day(f, hidden, post)
                flagged = rule.flags(issued)
                sim_rank = 1 + sum(queue_key(x) < queue_key(issued)
                                   for x in observed_queue if x.state != f.state) if flagged else None
                sim_top = f.state if sim_rank == 1 else observed_top
                if f.comparable:
                    summary = stats[h]
                    summary["comparable"] += 1
                    summary["changed_counts"] += hidden > 0
                    summary["crossed_threshold"] += flagged and real_rank is None
                    summary["rank_changed"] += sim_rank != real_rank
                    summary["top_priority_changed"] += sim_top != observed_top
                if example is None and h == 24 and sim_rank == 1 and real_rank is None:
                    example = [str(day), f.state, h]
                tests.append([hidden, post, sim_rank, sim_top])
            results[f.state] = [
                f.due, f.overdue, f.pre, f.post, round(f.baseline, 5) if f.baseline is not None else None,
                f.comparable, real_rank, observed_top, tests,
            ]
        records[str(day)] = results
    if not records:
        raise ValueError("No replay rows in the requested scenario period.")
    return dict(days=records, hours=list(HOURS), stats=stats,
                example=example or [next(iter(records)), next(iter(next(iter(records.values())))), HOURS[-1]])


def export(conn):
    start, end = HOLDOUT
    with conn.transaction():
        conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        rows = features(conn.execute("SELECT * FROM ops_daily ORDER BY day,state").fetchall())
        profiles = delay_profiles(conn, start, end)
        rule = Rule(**fit_and_evaluate(rows)["relative"]["train"]["rule"])
        result = scenario_summary(rows, profiles, rule, start, end)
    result.update(start=str(start), end=str(end), simulated=True,
                  rule={"min_excess": rule.min_excess, "rate_delta": rule.threshold})
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT / "ops-site/dist/scenario-data.js")
    parser.add_argument("--report", type=Path, default=ROOT / "docs/scenario-summary.json")
    args = parser.parse_args()
    with psycopg.connect(os.environ["DELIVERYIQ_DSN"], autocommit=True) as conn:
        result = export(conn)
    args.out.write_text("window.DELIVERY_SCENARIOS = " + json.dumps(result, separators=(",", ":")) + ";\n")
    args.report.write_text(json.dumps({k: v for k, v in result.items() if k != "days"}, indent=2) + "\n")
    print(json.dumps({k: v for k, v in result.items() if k != "days"}, indent=2))


if __name__ == "__main__":
    main()

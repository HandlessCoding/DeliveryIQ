"""Export historical aggregates and a chronological comparison for browser use."""
import argparse
from collections import defaultdict
import json
import os
from pathlib import Path

import psycopg

from deliveryiq.alerts import HOLDOUT, TRAIN, Rule, features, fit_and_evaluate, notifications, stage_note

ROOT=Path(__file__).resolve().parents[1]


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out",type=Path,default=ROOT/"ops-site"/"dist"/"ops-data.js")
    parser.add_argument("--report",type=Path,default=ROOT/"docs"/"backtest.json")
    args=parser.parse_args()
    with psycopg.connect(os.environ["DELIVERYIQ_DSN"]) as conn:
        conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        rows=conn.execute("SELECT * FROM ops_daily ORDER BY day,state").fetchall()
        evidence=conn.execute("""
            SELECT result,state_days,coalesce(digest,''),coalesce(error_category,'')
            FROM ops_refresh_runs ORDER BY id DESC LIMIT 12
        """).fetchall()
        quality=conn.execute("""
            SELECT count(*),
                count(*) FILTER (WHERE purchased_at IS NULL OR promised_at IS NULL
                                  OR promised_at::date < purchased_at::date),
                count(*) FILTER (WHERE delivered_at IS NOT NULL AND delivered_at < purchased_at)
            FROM delivery_orders
        """).fetchone()
    fs=features(rows)
    scores=fit_and_evaluate(fs)
    primary=Rule(**scores["relative"]["train"]["rule"])
    events={(f.day,f.state) for f in notifications(fs,primary)}
    window=defaultdict(list)
    top=None
    for f in fs:
        if not HOLDOUT[0]<=f.day<=HOLDOUT[1]:
            continue
        flag=primary.flags(f)
        window[str(f.day)].append([f.state,f.due,f.overdue,f.pre,f.post,
            round(f.baseline,5) if f.baseline is not None else None,
            round(f.excess,1) if f.excess is not None else None,flag,
            (f.day,f.state) in events,stage_note(f) if flag else "",f.ref_due,f.ref_weeks])
        # Choose a moderate-volume historic notification so the demo
        # illustrates the method without presenting the largest outlier.
        if (f.day,f.state) in events and f.day.month in (3,4,5) and f.due>=200 and top is None:
            top=f
    if top is None:
        top=next((f for f in fs if HOLDOUT[0]<=f.day<=HOLDOUT[1] and (f.day,f.state) in events),None)
    spec={"train":list(map(str,TRAIN)),"holdout":list(map(str,HOLDOUT)),
          "label":"Seeded disruptions are synthetic. Unmodified notification volume is not a false-positive rate."}
    output={"daily":window,"evaluation":scores,"protocol":spec,"refresh":evidence,"quality":quality,
            "focus":[str(top.day),top.state] if top else [next(iter(window)),""],
            "source_rows":quality[0]}
    args.out.parent.mkdir(parents=True,exist_ok=True)
    args.out.write_text("window.DELIVERY_OPS = "+json.dumps(output,separators=(",",":"))+";\n")
    args.report.write_text(json.dumps({"evaluation":scores,"protocol":spec,"example":output["focus"],
                                      "source_rows":quality[0],"state_days":len(fs)},indent=2)+"\n")
    print(json.dumps({"state_days":len(fs),"focus":output["focus"],
        "holdout":{k:{key:val for key,val in v["holdout"].items() if key!="scenarios"} for k,v in scores.items()}},indent=2))


if __name__=="__main__":
    main()

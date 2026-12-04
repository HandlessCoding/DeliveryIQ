"""As-issued and revised snapshots for a labeled late-arrival experiment."""
import argparse
from datetime import date, datetime, time, timedelta
import hashlib
import json
import os
from pathlib import Path

import psycopg

from deliveryiq.alerts import Rule, features, fit_and_evaluate

ROOT=Path(__file__).resolve().parents[1]
SCENARIO="rj-delivery-confirmation-lag-2018-03-06-v1"
DAY=date(2018,3,6)
STATE="RJ"
SOURCE_DELAY=4
ONE=timedelta(days=1)


def digest(items):
    return hashlib.sha256(json.dumps(items,default=str,separators=(",",":")).encode()).hexdigest()


def ensure_tables(conn):
    conn.execute((ROOT/"sql"/"late_scan.sql").read_text())


def snapshot(conn, scenario, operating, knowledge):
    if knowledge < operating:
        raise ValueError("Knowledge date cannot precede the operating date.")
    key=(scenario,operating,knowledge)
    row=conn.execute((ROOT/"sql"/"late_scan_snapshot.sql").read_text(),
        dict(scenario=scenario,operating=operating,knowledge=knowledge)).fetchone()
    fingerprint=digest([*key,*row])
    conn.execute("""
        INSERT INTO lag_snapshot VALUES (%s,%s,%s,%s,%s,%s,%s,%s)
        ON CONFLICT DO NOTHING
    """,(*key,*row,fingerprint))
    actual=conn.execute("""
        SELECT due,overdue,pre_handoff,post_handoff,digest FROM lag_snapshot
        WHERE (scenario,operating_day,knowledge_day)=(%s,%s,%s)
    """,key).fetchone()
    if actual!=(*row,fingerprint):
        raise ValueError("A published edition cannot be changed; use a new scenario version.")
    due,overdue,pre,post=row
    return dict(operating_day=str(operating),knowledge_day=str(knowledge),
                due=due,overdue=overdue,pre_handoff=pre,post_handoff=post,digest=fingerprint)


def seed(conn, name, state, day, delay_count):
    rows=conn.execute("""
        SELECT order_id,purchased_at,promised_at::date,handed_off_at,delivered_at
        FROM delivery_orders WHERE customer_state=%s AND promised_at::date BETWEEN %s AND %s
        AND purchased_at::date<=promised_at::date ORDER BY order_id
    """,(state,day-timedelta(days=6),day+ONE)).fetchall()
    eligible=[oid for oid,p,due,h,d in rows if due<=day and d and d>=p and d.date()==day]
    if delay_count<0 or len(eligible)<delay_count:
        raise ValueError("The cohort does not contain enough eligible confirmation events.")
    delayed=set(eligible[:delay_count])
    fingerprint=digest([name,state,day,delay_count,rows])
    inserted=conn.execute("""
        INSERT INTO lag_scenario VALUES (%s,%s,%s,%s,%s)
        ON CONFLICT DO NOTHING RETURNING scenario
    """,(name,state,day,fingerprint,delay_count)).fetchone()
    if not inserted:
        actual=conn.execute("SELECT source_digest FROM lag_scenario WHERE scenario=%s",(name,)).fetchone()
        if actual!=(fingerprint,):
            raise ValueError("Source changed for this scenario version; create a new version.")
        return
    with conn.cursor() as c:
        with c.copy("COPY lag_order FROM STDIN") as cp:
            for oid,p,due,_,_ in rows:
                cp.write_row((name,oid,p,due))
        with c.copy("COPY lag_event FROM STDIN") as cp:
            for oid,p,_,handoff,delivered in rows:
                if handoff is not None and handoff>=p:
                    cp.write_row((name,oid,"handoff",handoff,handoff))
                if delivered is not None and delivered>=p:
                    arrival=datetime.combine(day+ONE,time(12)) if oid in delayed else delivered
                    cp.write_row((name,oid,"delivered",delivered,arrival))


def run(conn,name=SCENARIO,state=STATE,day=DAY,delay_count=SOURCE_DELAY):
    with conn.transaction():
        conn.execute("SELECT pg_advisory_xact_lock(248431,115041)")
        ensure_tables(conn)
        seed(conn,name,state,day,delay_count)
        issued=snapshot(conn,name,day,day)
        updated=snapshot(conn,name,day,day+ONE)
        current=snapshot(conn,name,day+ONE,day+ONE)
        if issued!=snapshot(conn,name,day,day):
            raise AssertionError("The original edition changed.")
        return issued,updated,current


def export(conn):
    from dataclasses import replace
    issued,revised,current=run(conn)
    fs=features(conn.execute("SELECT * FROM ops_daily ORDER BY day,state").fetchall())
    original=next(f for f in fs if f.day==DAY and f.state==STATE)
    rule=Rule(**fit_and_evaluate(fs)["relative"]["train"]["rule"])
    for d in (issued,revised,current):
        f=original if d is not current else next(f for f in fs if f.day==DAY+ONE and f.state==STATE)
        shifted=replace(f,due=d["due"],overdue=d["overdue"],pre=d["pre_handoff"],post=d["post_handoff"])
        d.update(rate=round(shifted.rate,5),baseline=round(shifted.baseline,5),
                 excess=round(shifted.excess,1),meets_rule=rule.flags(shifted))
    if revised["overdue"]!=original.overdue or issued["overdue"]-revised["overdue"]!=SOURCE_DELAY:
        raise AssertionError("Scenario does not reconcile to the no-delay replay.")
    result=dict(state=STATE,scenario=SCENARIO,delayed_scans=SOURCE_DELAY,
                simulated=True,issued=issued,revised=revised,current=current)
    return result


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--out",type=Path,default=ROOT/"ops-site/dist/lag-data.js")
    p.add_argument("--report",type=Path,default=ROOT/"docs/late-scan-result.json")
    args=p.parse_args()
    with psycopg.connect(os.environ["DELIVERYIQ_DSN"],autocommit=True) as conn:
        result=export(conn)
    args.out.write_text("window.DELIVERY_LAG = "+json.dumps(result,separators=(",",":"))+";\n")
    args.report.write_text(json.dumps(result,indent=2)+"\n")
    print(json.dumps(result))


if __name__=="__main__":
    main()

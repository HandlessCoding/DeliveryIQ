"""Publish reproducible as-of snapshots, keeping the last good run on failure."""
import argparse
from datetime import date, timedelta
import hashlib
import json
import os
from pathlib import Path

import psycopg

from deliveryiq.load import refresh

BASE = Path(__file__).resolve().parents[1]
DDL = """
CREATE TABLE IF NOT EXISTS ops_daily (
    day date NOT NULL,
    state text NOT NULL,
    due integer NOT NULL,
    overdue integer NOT NULL,
    pre_handoff integer NOT NULL,
    post_handoff integer NOT NULL,
    PRIMARY KEY (day,state),
    CHECK (due > 0 AND overdue BETWEEN 0 AND due),
    CHECK (pre_handoff >= 0 AND post_handoff >= 0 AND pre_handoff + post_handoff = overdue)
);
CREATE TABLE IF NOT EXISTS ops_refresh_runs (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    recorded_at timestamptz NOT NULL DEFAULT now(),
    start_day date NOT NULL,
    end_day date NOT NULL,
    result text NOT NULL CHECK (result IN ('published','rejected')),
    state_days integer NOT NULL CHECK (state_days >= 0),
    digest text,
    error_category text
);
"""

def fingerprint(rows):
    return hashlib.sha256(json.dumps(rows, default=str, separators=(",", ":")).encode()).hexdigest()


def publish(conn, start, end, data=None):
    if not 0 <= (end - start).days <= 730:
        raise ValueError("Use an inclusive range of 1 to 731 days.")
    with conn.transaction():
        conn.execute(DDL)
    try:
        with conn.transaction(), conn.cursor() as cur:
            # Same lock as the source loader; prevents an overlapping source refresh.
            cur.execute("SELECT pg_advisory_xact_lock(248431, 115041)")
            if data is not None:
                refresh(conn, data)
            cur.execute("CREATE INDEX IF NOT EXISTS ops_due_date ON delivery_orders ((promised_at::date))")
            query = (BASE / "sql" / "replay.sql").read_text()
            rows = cur.execute(query, {"start": start, "end": end}).fetchall()
            seen_days = {row[0] for row in rows}
            required_days = {start + timedelta(days=i) for i in range((end-start).days+1)}
            if not required_days.issubset(seen_days):
                raise ValueError("Replay coverage is missing one or more requested days.")
            digest = fingerprint(rows)
            cur.execute("DELETE FROM ops_daily")
            with cur.copy("COPY ops_daily FROM STDIN") as cp:
                for row in rows:
                    cp.write_row(row)
            cur.execute("""
                INSERT INTO ops_refresh_runs(start_day,end_day,result,state_days,digest)
                VALUES (%s,%s,'published',%s,%s)
            """, (start,end,len(rows),digest))
    except (ValueError, OSError, psycopg.Error) as exc:
        with conn.transaction():
            conn.execute("""
                INSERT INTO ops_refresh_runs(start_day,end_day,result,state_days,error_category)
                VALUES (%s,%s,'rejected',0,%s)
            """, (start,end,type(exc).__name__))
        raise
    return len(rows),digest


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--start",type=date.fromisoformat,required=True)
    p.add_argument("--end",type=date.fromisoformat,required=True)
    p.add_argument("--data",type=Path,help="Optional source refresh before replay; both publish atomically.")
    args=p.parse_args()
    dsn=os.environ.get("DELIVERYIQ_DSN")
    if not dsn:
        p.error("Set DELIVERYIQ_DSN to a dedicated project database.")
    with psycopg.connect(dsn, autocommit=True) as conn:
        n,digest=publish(conn,args.start,args.end,args.data)
    print(json.dumps({"state_days":n,"sha256":digest}))


if __name__=="__main__":
    main()

"""Print the benchmark totals and matched-state investigation as JSON."""
import json
import os
from pathlib import Path
import psycopg
from psycopg.rows import dict_row

BASE = Path(__file__).resolve().parents[1]

def main():
    dsn = os.environ.get("DELIVERYIQ_DSN")
    if not dsn:
        raise SystemExit("Set DELIVERYIQ_DSN.")
    with psycopg.connect(dsn, row_factory=dict_row) as conn:
        conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        stats = {
            "quality": conn.execute(
                "SELECT sla_status, count(*) AS orders FROM order_metrics GROUP BY 1 ORDER BY 1"
            ).fetchall(),
            "ranked_states": conn.execute("""
                SELECT customer_state, count(*) AS eligible,
                    count(*) FILTER (WHERE late) AS late,
                    round(100 * avg(late::int), 2) AS late_pct
                FROM order_metrics WHERE sla_status = 'eligible'
                GROUP BY 1 ORDER BY 3 DESC, 1 LIMIT 8
            """).fetchall(),
            "matched_hotspots": conn.execute((BASE / "sql" / "hotspot.sql").read_text()).fetchall(),
            "hotspot_stages": conn.execute("""
                WITH target AS (
                    SELECT customer_state FROM order_metrics WHERE sla_status = 'eligible'
                    GROUP BY 1 ORDER BY count(*) FILTER (WHERE late) DESC, 1 LIMIT 2
                )
                SELECT customer_state, late, count(*) AS eligible, count(pre_carrier_days) AS usable_handoff,
                    round((percentile_cont(0.5) WITHIN GROUP (ORDER BY pre_carrier_days))::numeric, 2)
                        AS median_pre_carrier_days,
                    round((percentile_cont(0.5) WITHIN GROUP (ORDER BY in_transit_days))::numeric, 2)
                        AS median_transit_days
                FROM order_metrics JOIN target USING(customer_state)
                WHERE sla_status = 'eligible' GROUP BY customer_state, late ORDER BY customer_state, late
            """).fetchall(),
        }
    print(json.dumps(stats, indent=2, default=str))

if __name__ == "__main__":
    main()

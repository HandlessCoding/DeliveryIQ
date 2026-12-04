"""Export monthly/state aggregates from the existing DeliveryIQ database."""
import json
import os
from pathlib import Path

import psycopg


def main():
    with psycopg.connect(os.environ["DELIVERYIQ_DSN"]) as conn:
        conn.execute("SET TRANSACTION READ ONLY")
        rows = conn.execute("""
            SELECT customer_state, to_char(order_month, 'YYYY-MM'),
                   count(*) FILTER (WHERE sla_status = 'eligible'),
                   count(*) FILTER (WHERE late),
                   count(*) FILTER (WHERE sla_status = 'not_delivered'),
                   count(*) FILTER (WHERE sla_status IN ('missing_date', 'invalid_date_order'))
            FROM order_metrics GROUP BY 1, 2 ORDER BY 1, 2 NULLS LAST
        """).fetchall()
    assert rows and all(0 <= row[3] <= row[2] for row in rows)
    target = Path(__file__).resolve().parents[1] / "website" / "data.js"
    target.write_text("window.DELIVERY_DATA = " + json.dumps(rows, separators=(",", ":")) + ";\n",
                      encoding="utf-8")


if __name__ == "__main__":
    main()

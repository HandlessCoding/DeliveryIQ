"""Load a complete, validated snapshot of the two Olist source files."""
import argparse
import csv
import os
from datetime import datetime
from pathlib import Path

import psycopg

ORDERS = "olist_orders_dataset.csv"
CUSTOMERS = "olist_customers_dataset.csv"
ORDER_FIELDS = ("order_id", "customer_id", "order_status", "order_purchase_timestamp",
                "order_delivered_carrier_date", "order_delivered_customer_date",
                "order_estimated_delivery_date")
CUSTOMER_FIELDS = ("customer_id", "customer_state")
SQL_PATH = Path(__file__).resolve().parents[1] / "sql" / "model.sql"


def read_rows(path, required):
    with path.open(encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        missing = set(required) - set(reader.fieldnames or ())
        if missing:
            raise ValueError(f"{path.name}: missing columns {', '.join(sorted(missing))}")
        for row in reader:
            if None in row or any(row[name] is None for name in required):
                raise ValueError(f"{path.name}:{reader.line_num}: malformed CSV row")
            yield reader.line_num, {name: row[name].strip() for name in required}


def parse_time(value):
    if not value:
        return None
    dt = datetime.fromisoformat(value)
    if dt.tzinfo is not None:
        raise ValueError("expected a timestamp without timezone")
    return dt


def source_orders(directory):
    locations = {}
    for line, row in read_rows(directory / CUSTOMERS, CUSTOMER_FIELDS):
        cid, state = (row[k] for k in CUSTOMER_FIELDS)
        if not cid or cid in locations or len(state) != 2 or not state.isascii() or not state.isalpha():
            raise ValueError(f"{CUSTOMERS}:{line}: blank/duplicate customer or invalid state")
        locations[cid] = state.upper()

    seen = set()
    for line, row in read_rows(directory / ORDERS, ORDER_FIELDS):
        oid, cid, status, *dates = (row[k] for k in ORDER_FIELDS)
        if not oid or oid in seen or not status:
            raise ValueError(f"{ORDERS}:{line}: blank/duplicate order or missing status")
        if cid not in locations:
            raise ValueError(f"{ORDERS}:{line}: customer missing from location file")
        seen.add(oid)
        try:
            parsed = [parse_time(value) for value in dates]
        except ValueError as exc:
            raise ValueError(f"{ORDERS}:{line}: invalid timestamp ({exc})") from exc
        yield (oid, locations[cid], status.lower(), *parsed)
    if not seen:
        raise ValueError("Refusing to replace the database with an empty order file")


def refresh(conn, directory):
    with conn.transaction(), conn.cursor() as cur:
        cur.execute("SELECT pg_advisory_xact_lock(248431, 115041)")
        cur.execute(SQL_PATH.read_text(encoding="utf-8"))
        cur.execute("CREATE TEMP TABLE delivery_stage (LIKE delivery_orders INCLUDING ALL) ON COMMIT DROP")
        count = 0
        with cur.copy("COPY delivery_stage FROM STDIN") as copy:
            for row in source_orders(directory):
                copy.write_row(row)
                count += 1
        cur.execute("DELETE FROM delivery_orders")
        cur.execute("INSERT INTO delivery_orders SELECT * FROM delivery_stage")
    return count


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, required=True, help="Directory containing the two Olist CSVs")
    args = parser.parse_args()
    dsn = os.environ.get("DELIVERYIQ_DSN")
    if not dsn:
        parser.error("Set DELIVERYIQ_DSN to the project database connection string")
    with psycopg.connect(dsn) as conn:
        count = refresh(conn, args.data)
    print(f"Loaded {count:,} orders into the DeliveryIQ database.")


if __name__ == "__main__":
    main()

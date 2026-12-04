import csv
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import psycopg
from psycopg import sql

from deliveryiq.load import CUSTOMERS, CUSTOMER_FIELDS, ORDERS, ORDER_FIELDS, refresh, source_orders


def fixture(path):
    def write(name, header, rows):
        with (path / name).open("w", newline="") as f:
            writer = csv.writer(f)
            writer.writerow(header)
            writer.writerows(rows)
    write(CUSTOMERS, CUSTOMER_FIELDS, [("c", "SP"), ("d", "RJ")])
    date = "2018-01-01"
    promise = "2018-01-03"
    write(ORDERS, ORDER_FIELDS, [
        ("1", "c", "delivered", date, "2018-01-02", "2018-01-03 18:00", promise),
        ("2", "c", "delivered", date, "2018-01-02", "2018-01-05", promise),
        ("3", "d", "canceled", date, "", "", promise),
        ("4", "d", "delivered", date, "", "2018-01-04", ""),
        ("5", "d", "delivered", date, "", "2017-12-30", promise),
        ("6", "d", "delivered", date, "2018-01-05", "2018-01-03", promise),
    ])


class SourceTest(unittest.TestCase):
    def test_resolves_customers_and_rejects_duplicate_order(self):
        with TemporaryDirectory() as directory:
            path = Path(directory)
            fixture(path)
            rows = list(source_orders(path))
            self.assertEqual(len(rows), 6)
            self.assertEqual(rows[1][1], "SP")
            self.assertEqual(rows[-1][1], "RJ")
            with (path / ORDERS).open("a") as f:
                f.write("1,c,canceled,2018-01-01,,,2018-01-03\n")
            with self.assertRaisesRegex(ValueError, "duplicate order"):
                list(source_orders(path))


@unittest.skipUnless(os.environ.get("DELIVERYIQ_TEST_DSN"), "set DELIVERYIQ_TEST_DSN for PostgreSQL integration")
class DatabaseTest(unittest.TestCase):
    def test_real_database_refresh_metrics_and_rollback(self):
        from uuid import uuid4
        schema = "test_" + uuid4().hex
        with TemporaryDirectory() as directory, psycopg.connect(
                os.environ["DELIVERYIQ_TEST_DSN"], autocommit=True) as conn:
            conn.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema)))
            try:
                conn.execute(sql.SQL("SET search_path TO {}").format(sql.Identifier(schema)))
                path = Path(directory)
                fixture(path)
                self.assertEqual(refresh(conn, path), 6)
                self.assertEqual(refresh(conn, path), 6)
                query = ("SELECT order_id,sla_status,late,pre_carrier_days IS NOT NULL "
                         "FROM order_metrics ORDER BY order_id")
                expected = [
                    ("1", "eligible", False, True), ("2", "eligible", True, True),
                    ("3", "not_delivered", None, False), ("4", "missing_date", None, False),
                    ("5", "invalid_date_order", None, False), ("6", "eligible", False, False)]
                self.assertEqual(conn.execute(query).fetchall(), expected)
                with (path / CUSTOMERS).open("a") as f:
                    f.write("c,MG\n")
                with self.assertRaisesRegex(ValueError, "duplicate customer"):
                    refresh(conn, path)
                self.assertEqual(conn.execute(query).fetchall(), expected)
            finally:
                conn.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))


if __name__ == "__main__":
    unittest.main()

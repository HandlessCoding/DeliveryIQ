from datetime import date, datetime, timedelta
import os
import unittest
from uuid import uuid4

import psycopg
from psycopg import sql

from deliveryiq.late_scan import run, snapshot


@unittest.skipUnless(os.getenv("DELIVERYIQ_TEST_DSN"),"set DELIVERYIQ_TEST_DSN")
class LateScanTest(unittest.TestCase):
    def test_late_scan_changes_revision_not_as_issued_and_future_scan_stays_out(self):
        name="fixture-v1"; day=date(2018,3,6); next_day=day+timedelta(days=1)
        schema="lag_test_"+uuid4().hex
        with psycopg.connect(os.environ["DELIVERYIQ_TEST_DSN"],autocommit=True) as conn:
            conn.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema)))
            try:
                conn.execute(sql.SQL("SET search_path TO {}").format(sql.Identifier(schema)))
                conn.execute((__import__("pathlib").Path(__file__).resolve().parents[1]/"sql/model.sql").read_text())
                conn.execute("""
                    INSERT INTO delivery_orders VALUES
                    ('a','RJ','delivered','2018-03-03','2018-03-05','2018-03-06 23:30','2018-03-06'),
                    ('b','RJ','delivered','2018-03-03','2018-03-05','2018-03-07 00:00','2018-03-06'),
                    ('c','RJ','delivered','2018-03-07',NULL,NULL,'2018-03-07')
                """)
                initial,revision,current=run(conn,name,"RJ",day,1)
                self.assertEqual((initial["due"],initial["overdue"],initial["post_handoff"]),(2,2,2))
                self.assertEqual((revision["due"],revision["overdue"],revision["post_handoff"]),(2,1,1))
                self.assertEqual((current["due"],current["overdue"],current["pre_handoff"]),(3,1,1))
                self.assertEqual(run(conn,name,"RJ",day,1),(initial,revision,current))
                self.assertEqual(conn.execute("SELECT count(*) FROM lag_snapshot").fetchone(),(3,))
                with self.assertRaisesRegex(psycopg.Error,"append-only"):
                    conn.execute("UPDATE lag_snapshot SET overdue=0")
                with self.assertRaisesRegex(psycopg.Error,"append-only"):
                    conn.execute("DELETE FROM lag_event")
                with self.assertRaisesRegex(ValueError,"Source changed"):
                    run(conn,name,"RJ",day,0)
                self.assertEqual(snapshot(conn,name,day,day),initial)
                self.assertEqual(snapshot(conn,name,day,next_day),revision)
            finally:
                conn.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))

import csv
from dataclasses import replace
from datetime import date,timedelta
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from uuid import uuid4

import psycopg
from psycopg import sql

from deliveryiq.alerts import Feature, Rule, compare_rules, features, notifications
from deliveryiq.load import CUSTOMER_FIELDS, CUSTOMERS, ORDER_FIELDS, ORDERS
from deliveryiq.ops import publish


class AlertsTest(unittest.TestCase):
    def test_baseline_uses_only_four_previous_disjoint_windows(self):
        end=date(2018,3,31)
        rows=[(end-timedelta(days=lag),"RJ",100,10,4,6) for lag in (7,14,21,28)]
        rows.extend([(end,"RJ",100,35,5,30),(end+timedelta(days=7),"RJ",100,90,80,10)])
        f=next(x for x in features(rows) if x.day==end)
        self.assertEqual((f.ref_due,f.ref_overdue,f.ref_weeks),(400,40,4))
        self.assertEqual(f.excess,25)
        self.assertTrue(Rule("relative",.10,20).flags(f))
        self.assertFalse(Rule("relative",.10,20).flags(replace(f,ref_weeks=3)))

    def test_cooldown_and_clean_alert_not_credited(self):
        day=date(2018,3,1)
        base=Feature(day,"RJ",200,50,10,40,800,40,15,25,4)
        fs=[replace(base,day=day+timedelta(days=i)) for i in range(10)]
        rule=Rule("fixed",.15)
        self.assertEqual([f.day for f in notifications(fs,rule)],[day,day+timedelta(days=7)])
        result=compare_rules(fs,[(day,"RJ","sharp",fs[:5])],(day,day+timedelta(days=9)),rule)
        self.assertEqual(result["detected"],0)

    def test_seed_produces_genuinely_new_notification(self):
        start=date(2018,3,1)
        fs=[Feature(start+timedelta(days=i),"RJ",200,12,5,7,800,40,15,25,4) for i in range(5)]
        result=compare_rules(fs,[(start,"RJ","sharp",fs)],(start,start+timedelta(days=4)),Rule("relative",.04,8))
        self.assertEqual((result["historical_notifications"],result["detected"],result["median_days_to_alert"]),(0,1,0))


@unittest.skipUnless(os.getenv("DELIVERYIQ_TEST_DSN"),"set DELIVERYIQ_TEST_DSN")
class ReplayTest(unittest.TestCase):
    def test_no_future_events_midnight_and_atomic_rollback(self):
        first=date(2018,3,3); last=date(2018,3,5)
        schema="ops_test_"+uuid4().hex
        with TemporaryDirectory() as temp, psycopg.connect(os.environ["DELIVERYIQ_TEST_DSN"],autocommit=True) as conn:
            root=Path(temp)
            def write(name, header, rows):
                with (root/name).open("w",newline="") as out:
                    writer=csv.writer(out);writer.writerow(header);writer.writerows(rows)
            write(CUSTOMERS,CUSTOMER_FIELDS,[("x","RJ")])
            good=[
                ("a","x","delivered","2018-03-01","2018-03-04 08:00","2018-03-05 10:00","2018-03-03"),
                ("b","x","delivered","2018-03-01","2018-03-02","2018-03-03 23:59:59","2018-03-03"),
                ("c","x","delivered","2018-03-02","2018-03-03","2018-03-04 00:00","2018-03-03"),
                ("d","x","canceled","2018-03-04","", "", "2018-03-04"),
                ("e","x","delivered","2018-03-06","", "2018-03-06", "2018-03-03"),
            ]
            write(ORDERS,ORDER_FIELDS,good)
            conn.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema)))
            try:
                conn.execute(sql.SQL("SET search_path TO {}").format(sql.Identifier(schema)))
                n,digest=publish(conn,first,last,root)
                self.assertEqual(n,3)
                query="SELECT day,state,due,overdue,pre_handoff,post_handoff FROM ops_daily ORDER BY day,state"
                expected=[(first,"RJ",3,2,1,1),(first+timedelta(days=1),"RJ",4,2,1,1),
                          (last,"RJ",4,1,1,0)]
                self.assertEqual(conn.execute(query).fetchall(),expected)
                self.assertEqual(publish(conn,first,last,root),(n,digest))
                write(ORDERS,ORDER_FIELDS,[*good,good[0]])
                with self.assertRaisesRegex(ValueError,"duplicate order"):
                    publish(conn,first,last,root)
                self.assertEqual(conn.execute(query).fetchall(),expected)
                self.assertEqual(conn.execute("SELECT count(*) FROM delivery_orders").fetchone(),(5,))
                self.assertEqual(conn.execute("SELECT result FROM ops_refresh_runs ORDER BY id").fetchall(),
                                 [("published",),("published",),("rejected",)])
            finally:
                conn.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))

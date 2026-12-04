"""Exercise delay eligibility and queue impact without downloading Olist."""
from datetime import date
import os
from pathlib import Path
import unittest
from uuid import uuid4

import psycopg
from psycopg import sql

from deliveryiq.alerts import Feature, Rule
from deliveryiq.scenarios import delay_profiles, scenario_summary, simulate_state_day

ROOT = Path(__file__).resolve().parents[1]
DAY = date(2018, 3, 6)


class ScenarioTest(unittest.TestCase):
    def test_rank_can_flip_but_observed_baseline_is_unchanged(self):
        sp = Feature(DAY, "SP", 100, 22, 7, 15, 400, 40, 10, 30, 4)
        rj = Feature(DAY, "RJ", 100, 18, 5, 13, 400, 40, 10, 30, 4)
        result = scenario_summary(
            [sp, rj], [(DAY, "RJ", 24, 10, 8)], Rule("relative", .05, 10), DAY, DAY
        )
        rj_case = result["days"][str(DAY)]["RJ"]
        self.assertEqual(rj_case[0:4], [100, 18, 5, 13])
        self.assertEqual(rj_case[6:8], [None, "SP"])
        self.assertEqual(rj_case[8][2], [10, 8, 1, "RJ"])
        self.assertEqual(result["stats"][24]["crossed_threshold"], 1)
        self.assertEqual(result["stats"][24]["top_priority_changed"], 1)
        self.assertEqual(result["stats"][24]["comparable"], 2)
        self.assertEqual(result["stats"][6]["top_priority_changed"], 0)
        self.assertEqual((rj.overdue, rj.ref_overdue), (18, 40))

    def test_insufficient_coverage_stays_out_of_impact_totals(self):
        f = Feature(DAY, "RJ", 20, 4, 1, 3, 800, 80, 20, 60, 4)
        r = scenario_summary([f], [(DAY, "RJ", 24, 5, 5)], Rule("relative", .01, 1), DAY, DAY)
        self.assertEqual(r["stats"][24]["comparable"], 0)
        row = r["days"][str(DAY)]["RJ"]
        self.assertEqual(row[8][2], [5, 5, None, None])

    def test_invalid_delay_is_rejected(self):
        f = Feature(DAY, "RJ", 20, 4, 1, 3, 800, 80, 20, 60, 4)
        for hidden,post in [(17, 0), (2, 3), (-1, 0)]:
            with self.subTest(hidden=hidden,post=post), self.assertRaises(ValueError):
                simulate_state_day(f, hidden, post)


@unittest.skipUnless(os.getenv("DELIVERYIQ_TEST_DSN"), "set DELIVERYIQ_TEST_DSN")
class ScenarioSQLTest(unittest.TestCase):
    def test_calculates_exclusive_cutoff_and_correct_cohort(self):
        schema = "scenario_test_" + uuid4().hex
        with psycopg.connect(os.environ["DELIVERYIQ_TEST_DSN"], autocommit=True) as conn:
            conn.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema)))
            try:
                conn.execute(sql.SQL("SET search_path TO {}").format(sql.Identifier(schema)))
                conn.execute((ROOT / "sql/model.sql").read_text())
                conn.execute("""
                    INSERT INTO delivery_orders VALUES
                    ('a','RJ','delivered','2018-03-01','2018-03-05','2018-03-06 18:00:00','2018-03-06'),
                    ('b','RJ','delivered','2018-03-01',NULL,'2018-03-06 17:59:59','2018-03-06'),
                    ('c','RJ','delivered','2018-03-01','2018-03-07','2018-03-06 00:00:00','2018-03-06'),
                    ('d','RJ','delivered','2018-03-01','2018-03-05','2018-03-07 00:00:00','2018-03-06'),
                    ('e','RJ','delivered','2018-03-01','2018-03-05','2018-03-06 18:00:00','2018-03-07'),
                    ('f','SP','delivered','2018-03-01',NULL,'2018-03-05 23:59:59','2018-03-05')
                """)
                self.assertEqual(delay_profiles(conn, DAY, DAY), [
                    (DAY, "RJ", 6, 1, 1),
                    (DAY, "RJ", 12, 2, 1),
                    (DAY, "RJ", 24, 3, 1),
                ])
            finally:
                conn.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))

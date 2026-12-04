from datetime import date, timedelta
import unittest

from deliveryiq.alerts import Feature, Rule
from deliveryiq.policy_lab import WARMUP, dispatch, make_lab
from scripts.export_analyst import DIST, read_snapshot


class DispatchTests(unittest.TestCase):
    def test_cap_orders_by_excess_and_skipped_state_has_no_cooldown(self):
        first = date(2018, 3, 1)
        second = first + timedelta(days=1)
        rule = Rule("fixed", 0.12)
        def example(day, state, overdue):
            return Feature(day, state, 100, overdue, 0, overdue, 400, 40, 0, 40, 4)
        days = {
            first: [example(first, "SP", 30), example(first, "RJ", 31)],
            second: [example(second, "RJ", 35), example(second, "SP", 32)],
        }
        self.assertEqual(dispatch(days, rule, 1), {(first, "RJ"), (second, "SP")})
        self.assertEqual(dispatch(days, rule, None), {(first, "RJ"), (first, "SP")})
        self.assertEqual(dispatch(days, rule, 1, {(first, "SP"): example(first, "SP", 39)}),
                         {(first, "SP"), (second, "RJ")})
        self.assertEqual(dispatch({first: [example(first, "SP", 30), example(first, "RJ", 30)]}, rule, 1),
                         {(first, "RJ")})
        with self.assertRaises(ValueError):
            dispatch(days, rule, 0)


class PublicLabTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.snapshot = read_snapshot(DIST / "ops-data.js")
        cls.lab = make_lab(cls.snapshot)

    def test_holdout_limited_to_dates_with_public_references(self):
        self.assertEqual(WARMUP.isoformat(), "2018-01-29")
        self.assertEqual(self.lab["planted"], 16)
        self.assertTrue(all(start >= self.lab["start"] for start, _, _ in self.lab["cases"]))
        for cap, policies in self.lab["budgets"].items():
            for result in policies.values():
                self.assertEqual(len(result["cases"]), 16)
                self.assertEqual(result["detected"], sum(d is not None for d in result["cases"].values()))
                self.assertTrue(all(d is None or 0 <= d <= 4 for d in result["cases"].values()))
                if cap != "all":
                    self.assertLessEqual(result["peak_day"], int(cap))
        self.assertLess(self.lab["budgets"]["1"]["relative"]["alerts"],
                        self.lab["budgets"]["all"]["relative"]["alerts"])
        self.assertEqual(self.lab["budgets"]["1"]["relative"]["alerts"], 20)
        self.assertEqual(self.lab["budgets"]["1"]["fixed"]["alerts"], 37)

    def test_challenge_recommendations_match_historical_flags(self):
        for c in self.lab["challenges"]:
            self.assertEqual(date.fromisoformat(c["later"]) - date.fromisoformat(c["day"]), timedelta(days=7))
            rows = self.snapshot["daily"][c["day"]]
            ranks = sorted((r for r in rows if r[7]), key=lambda r: (-r[6], r[0]))
            self.assertEqual(c["recommended"], ranks[0][0] if ranks else None)
            for option in c["options"]:
                later = next((r for r in self.snapshot["daily"][c["later"]] if r[0] == option["state"]), None)
                self.assertEqual((option["later_due"], option["later_overdue"]),
                                 tuple(later[1:3]) if later else (None, None))


if __name__ == "__main__":
    unittest.main()

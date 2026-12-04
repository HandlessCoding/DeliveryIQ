# 60-second interview walkthrough

**0:00–0:12: the decision.** “I wanted an operations team to know what to
investigate today, not just how many orders were late last year. The project
replays Olist records as they would appear at the end of each day.”

**0:12–0:28: the alert.** Start on March 6, then click Next day. “Rio crosses
the alert rule: 61 of 287 recently due orders are still overdue. Its comparable
baseline says about 42. The extra work is concentrated after handoff, but
that's a lead, not proof that a carrier caused the delay.”

**0:28–0:43: the tradeoff.** Open Backtest. “I tuned on 2017, then evaluated
on Jan–Aug 2018. Both rules surfaced 12 of 18 seeded disruptions, but the
adaptive rule produced 22 historical notifications instead of 43. That measures
workload. I don't have ground truth to call the difference false positives.”

**0:43–1:00: trust.** Open Data checks. “I ran the same data twice and got
the same fingerprint. I then submitted a duplicate; the pipeline rejected it
and retained the published snapshot. My next step would be validating with
independently labeled route and scan data.”

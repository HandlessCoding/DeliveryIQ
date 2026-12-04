# DeliveryIQ v2: from dashboard to daily operations replay

## Business decision

At the end of a simulated operating day, decide which destination to investigate
first. Start on March 6, 2018, choose Rio de Janeiro, then click **Next day**.
Rio goes from **38/217 overdue (17.5%), no flag** to **61/287 overdue (21.3%)**.
On March 7 its reference rate is **14.7%**, equivalent to about **42.3** expected
overdue orders at today's volume, or **18.7** excess. Of the 61 overdue orders,
8 have no valid handoff recorded by the cutoff and 53 have one. The excess is
concentrated after recorded handoff, so ask for scan completeness, route and
service-level mix, and delivery attempts before attributing cause.

## Reproduce

Use a dedicated local PostgreSQL database; the refresh replaces the project's
analytic tables. See the [v1 instructions](../README.md) for the Olist CSVs,
Windows Docker Compose setup and DSN. After activating that setup:

```powershell
& .\.venv\Scripts\python.exe -m deliveryiq.ops --data data --start 2017-02-01 --end 2018-08-31
& .\.venv\Scripts\python.exe -m scripts.export_ops
$env:DELIVERYIQ_TEST_DSN = $env:DELIVERYIQ_DSN
& .\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

Open [the standalone replay](../ops-site/dist/index.html) locally in a web browser
after extracting all files. It runs offline after download, with no database or
sign-in needed for this local static copy. The separately hosted review site
contains the same aggregate snapshot. `ops_refresh_runs` records accepted or
rejected refreshes; run timestamps are not part of the published-row fingerprint.
The case study presents recorded quality evidence; it does not modify the database.

## Metric contract and verification

- The operating cohort is promises due over the selected seven-calendar-day
  window, known by the selected cutoff. Orders delivered by end-of-day are not
  in that day's outstanding overdue count. An event at next-day midnight is
  not visible yet. This is recent overdue workload, not all-time open backlog
  or v1's eventual late-delivery rate.
- Source purchase/delivery/handoff timestamps stand in for actual arrival
  times, which the dataset does not supply. Final status is not used to erase
  earlier facts. Missing cancellation timestamps may overstate open work.
- Compare the same ending weekday over four earlier **disjoint** seven-day
  cohorts. Require 80 current orders, 240 historical orders across all four
  periods, at least four percentage points above baseline and 12 excess orders.
  Rank investigations by excess, track pre/post-handoff differences, and
  suppress repeat notifications in a seven-day state cooldown.
- Python validates source keys; PostgreSQL applies constraints and publishes the
  source, snapshots and successful receipt in a single transaction. A rejected
  run writes a separate receipt. Duplicate source rows are rejected rather than
  silently re-counted.
- Six tests passed on PostgreSQL 17.12 and Python 3.12. Real-data replay:
  99,441 orders, 13,746 destination/day rows, same digest on repeat refresh.
  Appending a duplicate order rejected the actual Olist import and left that
  digest unchanged. Browser QA confirmed date navigation, queue, destination
  selection, backtest totals, and recorded refresh evidence.

## Chronological alert comparison

Tuned both rule families on Apr–Dec 2017 under the same four-notifications-per-week
training ceiling. Froze the choices and measured Jan–Aug 2018. Seeded disruptions
are isolated synthetic overlays, not observed incidents. Crediting only new
or earlier alerts and counting notifications on the unmodified replay avoids
calling an existing alert a detection. Report notification volume, not a
real-world false-positive estimate. Median delay is for credited detections.

| Rule | Seeded disruptions surfaced | Historical notifications | Median delay |
|---|---:|---:|---:|
| Adaptive state baseline (4 pp, 12 excess) | 12/18 | 22 (0.63/week) | 0 days |
| Fixed rate threshold (12%) | 12/18 | 43 (1.24/week) | 0.5 days |

The adaptive rule is preferable **for this replay**: equal synthetic detections
and fewer historical notifications. These 18 scenarios do not prove real-world
recall or incident reduction. The historical Rio narrative was selected from
observed alerts after evaluation, not used to set thresholds. The complete
[backtest output](backtest.json) lists seeds, dates, decisions and both results
(the PRNG seed constants are in the source).

Next experiment: test independently labeled carrier/route events and late data
arrivals, then check whether workload improvements persist on a second marketplace.

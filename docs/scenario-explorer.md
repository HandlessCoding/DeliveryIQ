# Scenario explorer: how scan delays change the queue

On the Operations Lab page, choose **Scenarios**, then select a date, state and
a 6-, 12-, or 24-hour delivery-confirmation delay. The historical replay and the
immutable late-scan example are separate and do not change.

The **Try it in 60 seconds** walkthrough starts with Rio on February 16, 2018,
then switches to São Paulo for a case where the count changes without a flag.
The comparison chart shows all three delays at once; the table underneath
still reflects only the selected delay.

Use **Share this case** to copy a link that restores the current date,
destination and delay. The link does not change the historical replay
selection. Invalid or incomplete links show the standard starting case.
**Download decision brief** saves a self-contained, print-friendly HTML
handoff for the current case. Open that file offline, or use the browser’s
Print menu to save it as PDF. It includes the recorded stage counts, queue
evidence and what the simulation cannot establish.

## Question and findings

If delivery confirmations were received late, how often would the investigation
queue send an analyst to a different place? We applied each delay to one state
on one operating day at a time, using the existing adaptive rule. Under a
24-hour delay, **43 of 991 comparable state-day simulations** newly qualified
for the queue, **53** changed the selected state's position, and **33** changed
the top priority. The tested delay sizes do not represent a distribution of
real-world ingestion lag.

| Uniform delay | Comparable state-days | Overdue count changed | Newly qualified | Queue position changed | Top priority changed |
| --- | ---: | ---: | ---: | ---: | ---: |
| 6 hours | 991 | 412 | 27 | 34 | 21 |
| 12 hours | 991 | 523 | 37 | 46 | 28 |
| 24 hours | 991 | 553 | 43 | 53 | 33 |

## Method

- SQL looks at delivery timestamps on the operating day, only among orders in
  its existing seven-day due cohort. A confirmation is hidden if its simulated
  receipt is at or after next midnight. A next-day event itself is never
  pulled back into yesterday. The after-handoff count uses handoff timestamps
  that were already known by that day's cutoff under the base replay.
- The corrected view includes the confirmations that occurred by the original
  operating cutoff. The shipping stages and order denominator stay comparable.
  Only the selected state-day is injected; other states, original alert records,
  and prior-week reference windows stay fixed.
- The same thresholds were selected on Apr–Dec 2017 and applied to the Jan–Aug
  2018 holdout. The comparison uses queue qualification before notification
  cooldown. Queue ordering uses unrounded excess with state code as a tie-break.
  A move from an empty queue to a first-priority state counts as a changed top.
- The denominator includes only state-days meeting the original minimum current
  and reference volumes. The table does not give estimated outage frequency,
  real false positives, or production impact. Olist does not publish ingestion
  times. Longer delays, multi-state disruptions, and repeated-day lag are
  outside this bounded counterfactual.

## Reproduce

1. Load the attributed Olist CSVs and run the [historical replay](operations-v2.md).
2. With the same dedicated development database, run
   `python -m deliveryiq.scenarios`. This writes the browser asset and the
   [aggregate summary](scenario-summary.json). No order or customer IDs are
   exported.
3. Open `ops-site/dist/index.html` locally. The explorer works without a server.
4. Run the existing PostgreSQL suite with `DELIVERYIQ_TEST_DSN` and use
   `node --test tests/test_scenario_export.cjs` to reconcile all published
   scenario records against the historical browser snapshot.

Hosted CI uses fixture-based PostgreSQL tests, Python compilation, JavaScript
syntax checks, and export reconciliation without downloading the raw CSVs.
The full export was generated and reconciled separately on the Olist dataset.

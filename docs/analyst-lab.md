# DeliveryIQ Analyst Lab

The new views use only the checked-in historical aggregate export. Neither
the original decision history nor the original alert backtest changes.

## Alert Policy Lab

Both policy thresholds are frozen at their original settings. One dispatched
notification consumes one investigation slot and starts the existing seven-day
state cooldown. **Share this comparison** creates a URL that restores both
the slot limit and case filter without modifying the historical replay.
Each day, sort qualified candidates by unrounded excess
over the state's baseline, breaking ties by state code. An alert that did not
get a slot does not start cooldown and can compete again the next day.

This capacity replay is narrower than the original January–August backtest:
the public browser data starts January 1, so four complete prior weekly
reference windows are possible starting January 29. The replay starts with
fresh cooldown state on January 29 and reports February 1–August 31. It keeps
16 of the original 18 seeded cases and evaluates both policies on the same
cases. Each case reruns the whole schedule independently with one state’s
five-day overlay; a notification counts as a detection only if it is new or
earlier than its counterpart in that policy's clean replay at the same cap.
Median alert time is conditional on detection. This is not a false-positive
rate, a recalibration, a production workload estimate, or a real incident test.

## Challenge and explanation

Challenge inputs use only the chosen cutoff. Reveal shows the historical state
at the next nonoverlapping seven-day cutoff, not a causal result or a grade.
The comparison recommendation is the first qualified adaptive state before
notification cooldown. Holding the slot is a valid decision.

Why This Alert follows the existing replay controls. It distinguishes volume,
the rate gap, excess, qualification and cooldown. Before/after stage excess
uses same-weekday reference totals where present. For early dates with
unavailable references, it shows the exported rounded summary and observed
stage counts without pretending to reconstruct exact contributions. The
stage breakdown cannot establish why a delay occurred.

## Reproduce

Run `python -m scripts.export_analyst` to regenerate the browser artifact and
`python -m scripts.export_analyst --check` to verify it. The exporter uses no
database and depends only on the standard library and the existing alert
calculation. Run `python -m unittest discover -s tests -p test_policy_lab.py -v`
for the focused tests.

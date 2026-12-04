# Late-arriving delivery confirmations

## The decision
A carrier can deliver an order before the cutoff while the confirmation arrives
the next day. If the dashboard simply re-runs yesterday with all the scans now
available, yesterday's operator appears to have seen numbers they never had.

In this **simulated** case, four actual Rio delivery event timestamps from
March 6 are given a synthetic receipt time of noon on March 7. The Olist
dataset does not contain these receipt timestamps or prove there was an
outage. Both views use the same 217-order operating cohort and a fixed
13.2% reference rate from prior weeks.

| Operating day | Information cutoff | Overdue | Excess | Rule met? |
| --- | --- | ---: | ---: | --- |
| March 6 | March 6 end-of-day, as issued | 42 / 217 | 13.3 | Yes |
| March 6 | March 7 end-of-day, revised | 38 / 217 | 9.3 | No |
| March 7 | March 7 end-of-day, distinct operating day | 61 / 287 | 18.7 | Yes |

[Open the live experiment](https://deliveryiq-operations-lab-faris.tidysorbet9.chatgpt.site/#late-scans)
and select **Reveal late scans**. The original edition and its ID stay visible.

## Contract
- The operating day defines the cohort and which events had happened by the
  end of business. The information cutoff defines which events had arrived.
  Both comparisons use an exclusive next-midnight boundary.
- The experiment uses an append-only ledger keyed by scenario, operating day,
  and information cutoff. A replay of identical inputs returns the same
  fingerprints. A revision gets a new key and digest; SQL rejects row updates
  and deletes. This is an application contract, not a claim that PostgreSQL
  administrators cannot alter the system.
- This bounded experiment keeps reference weeks unchanged and is separate from
  the main historical alert backtest. There is no live carrier ingestion or
  persistent browser write. Its public export contains aggregate counts only.
- Stability checks cover exact-midnight events, late events, duplicate
  scenario publication, source drift, and attempts to change a frozen record.

After the [operations replay](operations-v2.md) finishes, run
`python -m deliveryiq.late_scan` to regenerate the browser data and
[verification receipt](late-scan-result.json). Olist CSVs are downloaded
separately and not committed. The dashboard is in `ops-site/dist/index.html`.

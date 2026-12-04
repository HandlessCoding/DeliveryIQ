# DeliveryIQ | Where to investigate late delivery first

**Decision: investigate deliveries bound for Rio de Janeiro first.** Focus the
first investigation on the time from carrier handoff to customer delivery,
rather than assuming a state with the most late orders is the worst performer.

## Evidence

Of 99,441 historical Olist orders, 96,470 qualified for the on-time metric and
6,534 arrived after the promised date (6.77%). Orders delivered later on the
promised day count as on time. The denominator excludes 2,963 orders not marked
delivered and eight delivered orders missing required dates.

| Destination | Eligible | Late | Late rate | Late observed in matched groups | Expected at peer rates |
| --- | ---: | ---: | ---: | ---: | ---: |
| São Paulo | 40,494 | 1,820 | 4.49% | 1,128 / 24,725 | 2,542.4 |
| Rio de Janeiro | 12,350 | 1,495 | 12.11% | 1,129 / 7,207 | 481.1 |

São Paulo has the highest late-order count. Rio has the second-highest count and
about 648 more late orders than expected in the subset with a usable peer
comparison. Each benchmark uses other states in the same purchase month and
the exact same promised number of days, weighting peer rates by the target
state's order volume. A group needs 30 target and 30 peer orders to qualify.
The 648 difference is descriptive, not a count of orders a fix would save.

In Rio, late orders had a **30.17-day** median post-handoff duration versus
**7.92 days** for on-time orders. Median time before handoff was **3.12 vs
2.13 days**. This separate comparison is pooled, not promise-window-matched,
and uses 12,330 of 12,350 eligible Rio orders with usable handoff timestamps.

## Next step

Pull carrier IDs, origin/destination routes, handoff and scan events, failed
delivery attempts, and capacity data for Rio-bound shipments. Compare equivalent
routes and service levels before attributing the delay to one carrier, seller
or facility. This is historical Brazilian marketplace data, not a claim about
current operations or Amazon. Longer trips may reflect route or service mix;
matched promises and months alone don't resolve those differences.

Recompute via `python -m deliveryiq.report`. See [aggregate output](olist-results.json)
and the [original source](https://www.kaggle.com/olistbr/brazilian-ecommerce/home/).

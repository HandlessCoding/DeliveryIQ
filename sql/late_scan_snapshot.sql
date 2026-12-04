WITH cohort AS (
    SELECT o.scenario, o.order_id,
           bool_or(e.kind = 'delivered') IS TRUE AS delivered,
           bool_or(e.kind = 'handoff') IS TRUE AS handed_off
    FROM lag_order o
    LEFT JOIN lag_event e
      ON e.scenario = o.scenario AND e.order_id = o.order_id
     AND e.occurred_at < %(operating)s::date + 1
     AND e.received_at < %(knowledge)s::date + 1
    WHERE o.scenario = %(scenario)s
      AND o.due_on BETWEEN %(operating)s::date - 6 AND %(operating)s::date
      AND o.purchased_at < %(operating)s::date + 1
    GROUP BY o.scenario, o.order_id
)
SELECT count(*)::int,
       count(*) FILTER (WHERE NOT delivered)::int,
       count(*) FILTER (WHERE NOT delivered AND NOT handed_off)::int,
       count(*) FILTER (WHERE NOT delivered AND handed_off)::int
FROM cohort

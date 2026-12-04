-- $1 and $2 are supplied by the runner as date bounds.
-- An event at midnight belongs to the next day. A due date is the seller's
-- original calendar-day promise, not the date of eventual delivery.
WITH calendar AS (
    SELECT generate_series(%(start)s::date, %(end)s::date, interval '1 day')::date AS day
), seen AS (
    SELECT c.day, o.customer_state,
           o.delivered_at IS NULL OR o.delivered_at < o.purchased_at
               OR o.delivered_at >= c.day + 1 AS overdue,
           o.handed_off_at >= o.purchased_at AND o.handed_off_at < c.day + 1 AS known_handoff
    FROM calendar c
    JOIN delivery_orders o
      ON o.promised_at::date BETWEEN c.day - 6 AND c.day
     AND o.purchased_at < c.day + 1
     AND o.purchased_at::date <= o.promised_at::date
)
SELECT day, customer_state, count(*)::integer AS due,
       count(*) FILTER (WHERE overdue)::integer AS overdue,
       count(*) FILTER (WHERE overdue AND known_handoff IS NOT TRUE)::integer AS pre_handoff,
       count(*) FILTER (WHERE overdue AND known_handoff IS TRUE)::integer AS post_handoff
FROM seen
GROUP BY day, customer_state
ORDER BY day, customer_state

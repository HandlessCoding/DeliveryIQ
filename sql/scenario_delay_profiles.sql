-- Confirmations are delayed uniformly for only one state-day experiment.
-- For h hours, a receipt at exactly next midnight is not yet known.
WITH calendar AS (
    SELECT generate_series(%(start)s::date, %(end)s::date, interval '1 day')::date AS day
)
SELECT c.day, o.customer_state, f.hours,
       count(*)::integer AS hidden,
       count(*) FILTER (WHERE o.handed_off_at >= o.purchased_at
                         AND o.handed_off_at < c.day + 1)::integer AS hidden_post
FROM calendar c
JOIN delivery_orders o
  ON o.promised_at::date BETWEEN c.day - 6 AND c.day
 AND o.purchased_at::date <= o.promised_at::date
 AND o.delivered_at >= o.purchased_at
 AND o.delivered_at >= c.day
 AND o.delivered_at < c.day + 1
CROSS JOIN (VALUES (6), (12), (24)) AS f(hours)
WHERE o.delivered_at + make_interval(hours => f.hours) >= c.day + 1
GROUP BY c.day, o.customer_state, f.hours
ORDER BY c.day, o.customer_state, f.hours

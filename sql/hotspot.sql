-- For each of the two largest late-volume states, compare its rate with
-- all other states in the same purchase month and exact promise window.
-- Keep strata with at least 30 target and 30 peer orders.
WITH base AS (
    SELECT * FROM order_metrics WHERE sla_status = 'eligible'
), targets AS (
    SELECT customer_state, count(*) AS all_eligible,
        count(*) FILTER (WHERE late) AS all_late_orders
    FROM base GROUP BY 1 ORDER BY 3 DESC, 1 LIMIT 2
), state_cells AS (
    SELECT customer_state, order_month, promised_days, count(*) AS n,
        count(*) FILTER (WHERE late) AS late_n
    FROM base GROUP BY 1, 2, 3
), cells AS (
    SELECT *,
        sum(n) OVER cell - n AS peer_n,
        sum(late_n) OVER cell - late_n AS peer_late_n
    FROM state_cells
    WINDOW cell AS (PARTITION BY order_month, promised_days)
)
SELECT t.customer_state AS state, t.all_late_orders, t.all_eligible,
       coalesce(sum(c.n), 0)::bigint AS matched_orders,
       coalesce(sum(c.late_n), 0)::bigint AS matched_late,
       round(sum(c.n * c.peer_late_n / c.peer_n), 1) AS expected_at_peer_rates,
       round(sum(c.late_n - c.n * c.peer_late_n / c.peer_n), 1) AS difference_from_peer_rates
FROM targets t LEFT JOIN cells c
    ON c.customer_state = t.customer_state AND c.n >= 30 AND c.peer_n >= 30
GROUP BY 1, 2, 3 ORDER BY 2 DESC, 1;

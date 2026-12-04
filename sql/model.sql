CREATE TABLE IF NOT EXISTS delivery_orders (
    order_id text PRIMARY KEY,
    customer_state text NOT NULL,
    status text NOT NULL,
    purchased_at timestamp,
    handed_off_at timestamp,
    delivered_at timestamp,
    promised_at timestamp
);

CREATE OR REPLACE VIEW order_metrics AS
WITH classified AS (
    SELECT *,
        CASE
            WHEN status <> 'delivered' THEN 'not_delivered'
            WHEN purchased_at IS NULL OR delivered_at IS NULL OR promised_at IS NULL
                THEN 'missing_date'
            WHEN delivered_at < purchased_at OR promised_at::date < purchased_at::date
                THEN 'invalid_date_order'
            ELSE 'eligible'
        END AS sla_status,
        (handed_off_at IS NOT NULL AND handed_off_at >= purchased_at
            AND handed_off_at <= delivered_at) IS TRUE AS usable_handoff
    FROM delivery_orders
)
SELECT order_id, customer_state, status,
    date_trunc('month', purchased_at)::date AS order_month,
    promised_at::date - purchased_at::date AS promised_days,
    sla_status,
    CASE WHEN sla_status = 'eligible' THEN delivered_at::date > promised_at::date END AS late,
    CASE WHEN sla_status = 'eligible' THEN greatest(delivered_at::date - promised_at::date, 0) END AS days_late,
    CASE WHEN sla_status = 'eligible' AND usable_handoff
        THEN extract(epoch FROM handed_off_at - purchased_at) / 86400 END AS pre_carrier_days,
    CASE WHEN sla_status = 'eligible' AND usable_handoff
        THEN extract(epoch FROM delivered_at - handed_off_at) / 86400 END AS in_transit_days
FROM classified;

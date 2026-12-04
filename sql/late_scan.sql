CREATE TABLE IF NOT EXISTS lag_scenario (
    scenario text PRIMARY KEY,
    state text NOT NULL,
    operating_day date NOT NULL,
    source_digest char(64) NOT NULL,
    delayed integer NOT NULL CHECK (delayed >= 0)
);
CREATE TABLE IF NOT EXISTS lag_order (
    scenario text NOT NULL REFERENCES lag_scenario(scenario),
    order_id text NOT NULL,
    purchased_at timestamp NOT NULL,
    due_on date NOT NULL CHECK (due_on >= purchased_at::date),
    PRIMARY KEY (scenario, order_id)
);
CREATE TABLE IF NOT EXISTS lag_event (
    scenario text NOT NULL,
    order_id text NOT NULL,
    kind text NOT NULL CHECK (kind IN ('handoff','delivered')),
    occurred_at timestamp NOT NULL,
    received_at timestamp NOT NULL CHECK (received_at >= occurred_at),
    PRIMARY KEY (scenario, order_id, kind),
    FOREIGN KEY (scenario, order_id) REFERENCES lag_order(scenario,order_id)
);
CREATE TABLE IF NOT EXISTS lag_snapshot (
    scenario text NOT NULL REFERENCES lag_scenario(scenario),
    operating_day date NOT NULL,
    knowledge_day date NOT NULL CHECK (knowledge_day >= operating_day),
    due integer NOT NULL CHECK (due >= 0),
    overdue integer NOT NULL CHECK (overdue BETWEEN 0 AND due),
    pre_handoff integer NOT NULL CHECK (pre_handoff >= 0),
    post_handoff integer NOT NULL CHECK (post_handoff >= 0 AND pre_handoff + post_handoff = overdue),
    digest char(64) NOT NULL,
    PRIMARY KEY (scenario, operating_day, knowledge_day)
);
CREATE OR REPLACE FUNCTION lag_reject_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Late-scan records are append-only; publish a new revision instead.';
END;
$$;
CREATE OR REPLACE TRIGGER lag_scenario_append_only BEFORE UPDATE OR DELETE ON lag_scenario
FOR EACH ROW EXECUTE FUNCTION lag_reject_mutation();
CREATE OR REPLACE TRIGGER lag_order_append_only BEFORE UPDATE OR DELETE ON lag_order
FOR EACH ROW EXECUTE FUNCTION lag_reject_mutation();
CREATE OR REPLACE TRIGGER lag_event_append_only BEFORE UPDATE OR DELETE ON lag_event
FOR EACH ROW EXECUTE FUNCTION lag_reject_mutation();
CREATE OR REPLACE TRIGGER lag_snapshot_append_only BEFORE UPDATE OR DELETE ON lag_snapshot
FOR EACH ROW EXECUTE FUNCTION lag_reject_mutation();

-- Local synthetic proof only. Load into an isolated test schema.
CREATE TABLE queue_members (
    workspace_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    role text NOT NULL CHECK (role IN ('viewer', 'analyst', 'manager')),
    PRIMARY KEY (workspace_id, actor_id)
);

CREATE TABLE queue_cases (
    workspace_id uuid NOT NULL,
    alert_id text NOT NULL,
    assignee_id uuid,
    version integer NOT NULL DEFAULT 0,
    PRIMARY KEY (workspace_id, alert_id),
    FOREIGN KEY (workspace_id, assignee_id)
        REFERENCES queue_members (workspace_id, actor_id),
    CHECK ((version = 0 AND assignee_id IS NULL) OR
           (version = 1 AND assignee_id IS NOT NULL))
);

CREATE TABLE queue_claim_events (
    workspace_id uuid NOT NULL,
    alert_id text NOT NULL,
    case_version integer NOT NULL CHECK (case_version = 1),
    actor_id uuid NOT NULL,
    request_id uuid NOT NULL,
    expected_version integer NOT NULL CHECK (expected_version = 0),
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (workspace_id, alert_id, case_version),
    UNIQUE (workspace_id, alert_id, actor_id, request_id),
    FOREIGN KEY (workspace_id, alert_id) REFERENCES queue_cases (workspace_id, alert_id),
    FOREIGN KEY (workspace_id, actor_id) REFERENCES queue_members (workspace_id, actor_id)
);

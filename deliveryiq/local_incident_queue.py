"""Transactional claim mechanics for an isolated, synthetic local queue."""

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from psycopg import Connection
from psycopg.pq import TransactionStatus


class ClaimConflict(Exception):
    """The case changed or the request ID was reused with a different version."""


class QueueNotFound(Exception):
    """The case does not exist or the actor is not allowed to claim it."""


@dataclass(frozen=True)
class ClaimReceipt:
    version: int
    assignee_id: UUID
    recorded_at: datetime


def claim(
    conn: Connection,
    *,
    workspace_id: UUID,
    alert_id: str,
    actor_id: UUID,
    expected_version: int,
    request_id: UUID,
) -> ClaimReceipt:
    """Claim as a synthetic actor; actor identity is not authenticated here.

    Each call owns its transaction and requires a dedicated idle connection.
    A retry using the same actor, case, request ID and version returns the
    original receipt; other stale claims raise ClaimConflict.
    """
    if not conn.autocommit or conn.info.transaction_status != TransactionStatus.IDLE:
        raise ValueError("Claim requires an idle autocommit connection")
    with conn.transaction():
        conn.execute("SET TRANSACTION ISOLATION LEVEL READ COMMITTED")
        member = conn.execute(
            "SELECT role FROM queue_members WHERE workspace_id = %s AND actor_id = %s FOR SHARE",
            (workspace_id, actor_id),
        ).fetchone()
        if member is None or member[0] not in ("analyst", "manager"):
            raise QueueNotFound("Case is not available")
        case = conn.execute(
            """SELECT version, assignee_id FROM queue_cases
               WHERE workspace_id = %s AND alert_id = %s FOR UPDATE""",
            (workspace_id, alert_id),
        ).fetchone()
        if case is None:
            raise QueueNotFound("Case is not available")
        prior = conn.execute(
            """SELECT expected_version, case_version, actor_id, recorded_at
               FROM queue_claim_events
               WHERE workspace_id = %s AND alert_id = %s AND actor_id = %s AND request_id = %s""",
            (workspace_id, alert_id, actor_id, request_id),
        ).fetchone()
        if prior is not None:
            if prior[0] != expected_version:
                raise ClaimConflict("Request ID already used with a different version")
            return ClaimReceipt(prior[1], prior[2], prior[3])
        if case[0] != expected_version or case[1] is not None:
            raise ClaimConflict("Case is no longer open at that version")
        conn.execute(
            """UPDATE queue_cases SET assignee_id = %s, version = version + 1
               WHERE workspace_id = %s AND alert_id = %s""",
            (actor_id, workspace_id, alert_id),
        )
        event = conn.execute(
            """INSERT INTO queue_claim_events
               (workspace_id, alert_id, case_version, actor_id, request_id, expected_version)
               VALUES (%s, %s, %s, %s, %s, %s)
               RETURNING case_version, actor_id, recorded_at""",
            (workspace_id, alert_id, expected_version + 1, actor_id, request_id, expected_version),
        ).fetchone()
        return ClaimReceipt(event[0], event[1], event[2])

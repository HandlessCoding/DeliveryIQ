"""Opt-in integration tests against disposable, local PostgreSQL only."""

from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
from threading import Barrier
from time import monotonic, sleep
import unittest
from uuid import uuid4

import psycopg
from psycopg import sql

from deliveryiq.local_incident_queue import ClaimConflict, QueueNotFound, claim


DSN = os.getenv("DELIVERYIQ_QUEUE_TEST_DSN")
SCHEMA = Path(__file__).resolve().parents[1] / "sql" / "local_incident_queue.sql"


@unittest.skipUnless(DSN, "set DELIVERYIQ_QUEUE_TEST_DSN to a disposable local database")
class LocalIncidentQueueTest(unittest.TestCase):
    def setUp(self):
        target = psycopg.conninfo.conninfo_to_dict(DSN)
        if (target.get("host") not in ("127.0.0.1", "::1", "localhost")
                or target.get("hostaddr")
                or target.get("service")
                or os.getenv("PGHOSTADDR")
                or os.getenv("PGSERVICE")):
            self.fail("Queue fixture requires an explicit loopback host")
        self.schema = "queue_test_" + uuid4().hex
        self.workspace = uuid4()
        self.analysts = (uuid4(), uuid4())
        self.alert = "synthetic-issued:2026-01-01:RJ"
        self.db = psycopg.connect(DSN, autocommit=True)
        self.addCleanup(self.db.close)
        self.db.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(self.schema)))
        self.addCleanup(self.db.execute, sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(self.schema)))
        self.configure(self.db)
        self.db.execute(SCHEMA.read_text(encoding="utf-8"))
        for actor in self.analysts:
            self.db.execute("INSERT INTO queue_members VALUES (%s, %s, 'analyst')", (self.workspace, actor))
        self.db.execute("INSERT INTO queue_cases (workspace_id, alert_id) VALUES (%s, %s)",
                        (self.workspace, self.alert))

    def configure(self, conn):
        conn.execute(sql.SQL("SET search_path TO {}, pg_catalog").format(sql.Identifier(self.schema)))
        conn.execute("SET lock_timeout = '10s'")

    def claim(self, conn, actor, token, version=0, workspace=None):
        return claim(conn, workspace_id=workspace or self.workspace, alert_id=self.alert,
                     actor_id=actor, request_id=token, expected_version=version)

    def test_simultaneous_claims_produce_exactly_one_event(self):
        ready = Barrier(3, timeout=5)
        label = self.schema
        requests = [(actor, uuid4()) for actor in self.analysts]

        def submit(actor, token):
            with psycopg.connect(DSN, autocommit=True, application_name=label) as conn:
                self.configure(conn)
                ready.wait()
                try:
                    return self.claim(conn, actor, token)
                except ClaimConflict:
                    return None

        with ThreadPoolExecutor(max_workers=2) as pool:
            with self.db.transaction():
                self.db.execute("SELECT FROM queue_cases FOR UPDATE")
                futures = [pool.submit(submit, actor, token) for actor, token in requests]
                ready.wait()
                # Observe both real connections blocked on the same case before
                # releasing the test-held row lock; this is not a sequential race.
                deadline = monotonic() + 5
                while monotonic() < deadline:
                    waiting = self.db.execute(
                        """SELECT count(*) FROM pg_stat_activity
                           WHERE application_name = %s AND wait_event_type = 'Lock'""",
                        (label,),
                    ).fetchone()[0]
                    if waiting == 2:
                        break
                    self.db.execute("SELECT pg_stat_clear_snapshot()")
                    sleep(0.01)
                self.assertEqual(waiting, 2)
            results = [future.result(timeout=5) for future in futures]
        winners = [(request, outcome) for request, outcome in zip(requests, results) if outcome is not None]
        self.assertEqual(len(winners), 1)
        (actor, token), result = winners[0]
        self.assertEqual((result.version, result.assignee_id), (1, actor))
        self.assertEqual(self.claim(self.db, actor, token), result)
        self.assertEqual(self.db.execute("SELECT version, assignee_id FROM queue_cases").fetchall(), [(1, actor)])
        self.assertEqual(self.db.execute("SELECT actor_id, request_id FROM queue_claim_events").fetchall(),
                         [(actor, token)])

    def test_idempotent_retry_and_reject_changed_payload(self):
        actor = self.analysts[0]
        token = uuid4()
        receipt = self.claim(self.db, actor, token)
        self.assertEqual(self.claim(self.db, actor, token), receipt)
        with self.assertRaises(ClaimConflict):
            self.claim(self.db, actor, token, version=1)
        with self.assertRaises(ClaimConflict):
            self.claim(self.db, actor, uuid4(), version=1)
        self.assertEqual(self.db.execute("SELECT count(*) FROM queue_claim_events").fetchone(), (1,))

    def test_viewers_and_nonmembers_cannot_claim(self):
        viewer = uuid4()
        self.db.execute("INSERT INTO queue_members VALUES (%s, %s, 'viewer')",
                        (self.workspace, viewer))
        with self.assertRaises(QueueNotFound):
            self.claim(self.db, viewer, uuid4())
        with self.assertRaises(QueueNotFound):
            self.claim(self.db, uuid4(), uuid4())
        with self.assertRaises(QueueNotFound):
            self.claim(self.db, self.analysts[0], uuid4(), workspace=uuid4())
        self.assertEqual(self.db.execute("SELECT version, assignee_id FROM queue_cases").fetchall(), [(0, None)])

    def test_event_failure_rolls_back_assignment(self):
        self.db.execute("ALTER TABLE queue_claim_events ADD CHECK (case_version <> 1)")
        with self.assertRaises(psycopg.errors.CheckViolation):
            self.claim(self.db, self.analysts[0], uuid4())
        self.assertEqual(self.db.execute("SELECT version, assignee_id FROM queue_cases").fetchall(), [(0, None)])
        self.assertEqual(self.db.execute("SELECT count(*) FROM queue_claim_events").fetchone(), (0,))

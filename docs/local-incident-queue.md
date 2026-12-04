# Local shared queue proof

This is a PostgreSQL proof of concurrent claiming, not a hosted incident queue.
No frontend route, external authentication, real accounts, published data, or
incident notes are involved. The fixture seeds two synthetic analyst IDs and one
synthetic case in a new disposable schema per test.

Use a disposable local PostgreSQL database and the project's usual Python
dependencies. Set `DELIVERYIQ_QUEUE_TEST_DSN` to its explicit loopback connection
string, then run:

```sh
python -m unittest discover -s tests -p 'test_local_incident_queue.py' -v
```

The tests skip without that variable. The database role needs permission to
create schemas and see its own sessions in `pg_stat_activity`. The fixture
drops only its randomly named schemas; do not point it at a shared or forwarded
database. No changes are made to the existing browser store.

The concurrency test holds a case row lock and observes both analyst sessions
waiting for it before releasing it. Only one version-0 claim can succeed,
creating exactly one version-1 assignment and one event. The loser gets a
conflict. Retrying the winner's same request returns the original receipt;
reusing its request ID with a changed version conflicts. The remaining tests
cover workspace isolation and rollback when event insertion fails.

This fixture passes synthetic actor IDs directly to Python. Never use a browser
or caller-supplied actor ID as authenticated identity in a hosted version.
The [shared queue design](shared-incident-queue.md) describes the separate
production decisions and later work, including role management, reassignment,
decision notes, privacy, and deployment.

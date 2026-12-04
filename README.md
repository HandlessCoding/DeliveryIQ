# DeliveryIQ
**[Live Operations Lab](https://deliveryiq-lemon.vercel.app/)** · [Late-scan experiment](docs/late-scans.md) · [Replay and backtest](docs/operations-v2.md) · [Walkthrough script](docs/walkthrough.md).

V2 squares what happened with what was known at the time. It replays daily
operating cohorts, compares two alert rules on a chronological holdout, and
shows how a revised day can coexist with an immutable as-issued snapshot.

**Try it:** Open the Operations Lab, select **Late scans**, then **Reveal late
scans**. The originally issued snapshot stays visible while the revised copy
changes. Follow the [SQL runbook](docs/operations-v2.md) to regenerate it.

The [scenario explorer](docs/scenario-explorer.md) tests 6-, 12-, and 24-hour
receipt delays across the holdout and shows when the investigation queue changes.
The [Analyst Lab](docs/analyst-lab.md) compares staffing caps, runs a
cutoff-based decision challenge, and explains qualification and cooldown.
[Event Replay](docs/event-replay.md) simulates the arrival of aggregate
events, including late confirmations and duplicates. The
[Incident Workbench](docs/incident-workbench.md) lets visitors triage an
issued historical alert with a browser-local decision history.
[Replay Sessions](docs/replay-sessions.md) uses a deterministic Vercel API
to compare configurable state-days and restore a specific checkpoint.

A Business Intelligence portfolio project: **Given one investigation slot,
where should marketplace operations look first to reduce late deliveries?**

Open the [v1 dashboard](https://deliveryiq-faris.tidysorbet9.chatgpt.site) or start with the [decision memo](docs/decision-memo.md). This is an independent
case study on public historical Olist data, not an Amazon project.

## Stack and data flow

Olist orders + customers CSVs → Python validation and PostgreSQL COPY into
transactional staging → one-row-per-order table → SQL eligibility, lateness,
and duration logic → Streamlit dashboard and SQL investigation report.

The loader validates a many-to-one customer lookup, rejects duplicate order
keys and orphaned customers, and replaces a dedicated table atomically so
reruns don't append duplicates. It reports empty source files as errors rather
than replacing a valid snapshot with no orders. A missing date is excluded from
the SLA metric and counted separately. An unusable carrier timestamp excludes
the order from the duration breakdown only. Purchase-date filters can't assign
missing purchase dates to a month; such records still appear in the unfiltered
quality totals.

## Run on Windows

Requires Python 3.12 and PostgreSQL 17. From PowerShell at the project root,
start a dedicated local database with Docker Desktop and Compose, or point the
DSN at a dedicated empty PostgreSQL database you already created. Do not point
it at a shared database. The included Compose service binds to localhost only
and its password is for local development only.

1. Download the [Olist public dataset](https://www.kaggle.com/olistbr/brazilian-ecommerce/home/)
   and put `olist_orders_dataset.csv` and `olist_customers_dataset.csv` in `data/`.
   The raw CSVs are not included here.
2. Run:

```powershell
docker compose up -d --wait
py -3.12 -m venv .venv
& .\.venv\Scripts\python.exe -m pip install -r requirements.txt
$env:DELIVERYIQ_DSN = "postgresql://deliveryiq:deliveryiq-local-only@127.0.0.1:55432/deliveryiq"
& .\.venv\Scripts\python.exe -m deliveryiq.load --data data
& .\.venv\Scripts\python.exe -m deliveryiq.report
& .\.venv\Scripts\python.exe -m streamlit run app.py --server.address 127.0.0.1
```

On Linux/macOS, use `python3.12 -m venv .venv`, `.venv/bin/python` in place
of the Windows executable, and `export DELIVERYIQ_DSN=...` to set the DSN.
Open the URL printed by Streamlit (normally http://127.0.0.1:8501).

## Verification and walkthrough

```powershell
$env:DELIVERYIQ_TEST_DSN = $env:DELIVERYIQ_DSN
& .\.venv\Scripts\python.exe -m unittest discover -s tests -v
& .\.venv\Scripts\python.exe scripts/check_olist_dashboard.py
```

The fixture test verifies duplicate rejection. The database test creates and
drops a unique test schema, checking same-day delivery, late delivery, excluded
statuses/dates, invalid handoff, idempotency, and rollback. The dashboard smoke
requires the full Olist dataset. Verified on PostgreSQL 17.12 and Python 3.12 in
a Linux environment, with 99,441 orders loaded on two consecutive runs.
The Windows and Docker Compose commands are documented but not executed.

For a two-minute walkthrough: start with the state ranking and compare São Paulo
by count with Rio by rate. Show why a same-day evening delivery is on time in
the fixture test. Then open the memo to explain how the matched comparison
changed the decision. The old dashboard remains available as the v1 baseline.

## Public website

The standalone site is in `website/`: HTML, CSS, JavaScript, and precomputed
state-by-month aggregates. Open `website/index.html` in your browser for a
local preview. After loading the Olist data, set the same database connection
and run `python scripts/export_snapshot.py` to rebuild the snapshot.

## Data attribution

This noncommercial portfolio case study uses the
[Brazilian E-Commerce Public Dataset by Olist](https://www.kaggle.com/datasets/olistbr/brazilian-ecommerce).
The source dataset is licensed [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).
The derived data is grouped by state and purchase month; raw source files and
order/customer identifiers are not distributed. See [data notes](docs/data-attribution.md).

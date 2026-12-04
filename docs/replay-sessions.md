# Replay Sessions

Use **Replay Sessions** below the fixed Event Replay demo. Choose a state-day,
a receipt delay from 0 to 24 hours, and a duplicate rate from 0 to 100%. The
API uses the same checked-in Olist aggregate as the historical replay. It
constructs at most three receipt batches from the published overdue evidence.
Arrival times, batches and duplicate deliveries are simulated; the rate is
rounded to an attainable number of duplicate batches. There are no order or
customer identifiers in the response.

The API computes the complete bounded schedule in one request. The page plays
it locally, so changes in speed do not make more requests or change the
result. Timely and delayed issued totals are shown next to the final count.
Late receipts can create revisions; a duplicate never changes the current or
issued count. The fixed Rio demo, historical replay and backtest are unchanged.

Pause and choose **Share this checkpoint**. The link holds the settings, cursor
and version of the public fixture, not a session record, cookie or secret. On
open the server reconstructs the schedule deterministically. A mismatched
version is rejected by the client rather than silently presenting a different
result. The server does not persist replay state or store incident notes.

## Interactive tours

Select **Explore the guided tour** from the homepage to start at Daily
Operations or choose a chapter. The tour spotlights real dashboard controls
and evidence, from alert inspection through the workbench and source limits.
Use **Next step**, **Back**, **Chapters**, or **Exit tour**. The tour itself
does not change settings, download files, or write practice notes.

For the shorter replay-only walkthrough, select **Just the Rio replay** from
the homepage, or **Start walkthrough**
in Replay Sessions. The inline guide starts Rio on March 6, 2018 at the
cutoff, compares a zero-delay run for the same date, then reveals both final
counts. Each step spotlights its evidence and dims the rest of the page.
Exit, press Escape, or move focus to a manual control to restore the full
view. Finishing leaves the comparison open. Opening an existing checkpoint does
not start the walkthrough. The guide itself is not stored in a link or sent
to a server; the existing share button still links to the primary checkpoint.

## Contract

`GET /api/replay?date=2018-03-06&state=RJ&delay=8&duplicates=50&step=0`

A valid response provides the effective settings, version and fingerprint,
cohort summary, ordered timeline, issued/revised editions and final
comparison. The cursor starts at zero; use the response’s `maxStep` to bound
the next request. An omitted field uses the demo default. Invalid, duplicate
or unknown parameters get a JSON error; unsupported historical state-days
return 404. Methods other than GET return 405. Test locally with
`node --test tests/test_replay_api.cjs` (no database or API key).

The browser-local Incident Workbench remains private to its browser. See the
[shared queue proposal](shared-incident-queue.md) for ownership and roles;
that service has not been provisioned.

## Compare two runs

After loading or resuming a primary run, use **Compare two replay runs** to
load another delay and duplicate rate for the same operating day and state.
The alternate opens at the latest checkpoint received at or before the
primary checkpoint time (including any events at the same timestamp). Then
step either run independently, or use **Match primary time** to realign the
alternate. The table distinguishes checkpoint evidence from full-run issue
and final totals, which stay visible even before those events are replayed.

Loading or stepping the alternate does not reset the primary or change its
share link. A checkpoint link still opens only the primary run. Changing the
primary run clears the alternate; an alternate request that fails leaves both
the primary and any previously loaded alternate intact. Both schedules use
the same fixture version and the existing replay endpoint.

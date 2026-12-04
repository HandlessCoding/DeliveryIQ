# Shared Incident Queue: proposed v1

**Design only.** No accounts, infrastructure, costs, or new data collection are
authorized by this document.

## Goal and boundaries

Keep the public Operations Lab and its browser-local practice mode useful without
sign-in. Add an invite-only team queue where two people see the same assignment
and the right person can record a decision. Start with published historical
issued alerts only, keyed by `olist-issued:YYYY-MM-DD:ST`. Never make cases from
cooldown-suppressed candidates, live replay projections, or client-submitted
evidence. Keep issued evidence read-only and link to the source replay. Keep
the existing dispositions and required 1–500-character note. A disposition
ends the review; **Investigate** does not create a downstream task in v1.
No notifications, public signups, live incident ingestion, or reopening in v1.

## Roles and actions

The **workspace owns the case**; the assigned analyst is responsible for its
review. A person can have different roles in different workspaces. A signed-in
nonmember has the same access as an anonymous visitor. New team members join
only by invitation.

| Action | Anonymous / nonmember | Viewer | Analyst | Manager |
| --- | --- | --- | --- | --- |
| Read published historical evidence | Yes | Yes | Yes | Yes |
| Read workspace queue, assignments, dispositions and activity metadata | No | Yes | Yes | Yes |
| Read workspace decision notes | No | No | Yes | Yes |
| Claim an unassigned case for self | No | No | Yes | Yes |
| Transfer an unresolved case to an active Analyst or Manager | No | No | Own cases only | Any case |
| Assign an open case or release an unresolved assignment | No | No | No | Yes |
| Resolve a claimed case with a note | No | No | Current assignee only | Current assignee only |
| Invite members or change their access | No | No | No | Yes |

No implicit manager override to close a case: managers first make a visible
assignment change. Assignments identify an authenticated account, not a
user-entered alias. Reject revocation/downgrades that would strand an unresolved
assignment until it is transferred or released; preserve existing history.
Prevent removing the last manager. Authorization is checked server-side per
request, including current workspace membership. The client doesn't assert the
actor, role, workspace membership, or event timestamp.

## API and records

Separate public evidence from protected team endpoints. Use the same-origin
site where practical; authenticated responses are not publicly cacheable. Show
a distinct **Team queue** mode, with no fallback from a failed team save to a
successful-looking browser-local write.

- `GET /api/workspaces/{workspace}/incidents`: paginated/filterable queue by
  status, assignee, and disposition. Return no note bodies in list responses.
- `GET /api/workspaces/{workspace}/incidents/{alert}`: current state, version,
  evidence reference, and paginated activity; include note bodies only for
  roles permitted to read them.
- `POST /api/workspaces/{workspace}/incidents/{alert}/actions`: one explicit
  action (`claim`, `assign`, `release`, or `resolve`), expected version, and
  client-generated idempotency key. Resolve requires a disposition and note.
  Return `409` on stale state, then refresh for review rather than automatically
  replaying the action. Use a uniform not-found response for inaccessible
  workspace/incident IDs to avoid disclosing their existence.
- Manager-only membership actions should use separate routes or the identity
  provider's invite flow with server-side workspace enforcement.

Minimal relational records:

| Record | Purpose |
| --- | --- |
| `workspaces`, `workspace_memberships` | Workspace ID; unique workspace/account pair; active flag and role. Use a stable identity-provider subject, not an email address, as the account reference. |
| `issued_alerts` | Allowlisted historical IDs, edition/evidence reference and immutable published facts. |
| `incidents` | Unique `(workspace_id, alert_id)`; status, assignee, disposition, version. Seed from the issued alert list when creating a workspace. |
| `incident_events` | Unique `(workspace_id, alert_id, version)`; server timestamp, action, actor ID, assignment before/after, and resulting disposition. |
| `incident_notes` | One protected note body for the resolution event. Keep free text out of event metadata, URLs, logs, and telemetry. |
| `incident_requests` | Unique scoped request key per workspace/case/actor; request fingerprint and recorded response reference, without duplicating plaintext notes. |

Use foreign keys scoped by workspace. Each write is a single transaction: check
membership/assignee eligibility consistently with concurrent membership
changes, lock the case row, verify expected version and allowed transition,
append the activity event (and note if applicable), update the case/version,
and commit together. A duplicate key with the same request returns the
original outcome after rechecking authorization; a different payload with the
same key is rejected. A lost network response can therefore be retried without
duplicating history. If two people claim the same version, exactly one wins;
a transfer racing a decision also has exactly one winner. Order activity by
version and display server time in UTC.

The application cannot edit or delete activity through ordinary actions, but
this is scoped operational history, not a tamper-proof compliance log. Warn
users not to enter customer details, secrets, or other private information.
Before activation agree on note visibility (the matrix is a proposal),
retention windows for notes/history/request keys and backups, who can export
and what export includes, and how authorized deletions, redactions, and
workspace closure affect the audit trail and backups. Do not expose a general
export or delete endpoint until those policies are settled.

## Options and activation

- **Recommended:** managed identity with existing PostgreSQL conventions, but
  use a separate queue database/schema and restricted application credentials,
  distinct from public evidence loaders. This gives clear transactional rules
  and less auth maintenance, at the cost of provider setup and ongoing
  operations. Choose a provider and cost ceiling before provisioning.
- **Hosted auth and data bundle:** can simplify staging, but introduces provider
  coupling and requires testing database-level workspace policy and server
  access. Avoid building password storage or rolling custom authentication.
- **Keep the browser demo only** if there is no real team to pilot with. It has
  no shared state but also no account administration or private data to retain.

The owner must choose the pilot audience, initial workspace/manager, hosting
owner, budget, and data/privacy rules above. Until then, leave the public demo
untouched. Once approved, stage with synthetic members and notes first, then
enable an invite-only pilot behind a workspace flag. Browser practice records
stay in that browser: no auto-import, copying, deletion, or upload on sign-in.
Start shared cases open from published evidence. Any future import would need
its own opt-in preview and clear imported provenance. If the pilot fails,
disable team access and writes but preserve stored data per the agreed policy;
the public demo remains available.

## Acceptance checks

1. In separate browser sessions, Analyst A claims a case, Analyst B sees that
   assignment after refresh, A transfers it to B, and B resolves with a note.
   Viewer can see the disposition and activity but not the note. Anonymous
   visitors still see only published evidence; practice mode still works.
2. With real PostgreSQL, race two claims and separately race a transfer and
   resolution; the loser gets a conflict with no partial records. Simulate
   response loss and retry; exactly one version/event/note is persisted.
3. Test every role/action directly at the API, including guessed cross-workspace
   IDs, membership removal, forged actor IDs, cooldown-only IDs, malformed
   notes, and unsafe note markup. Check caches, logs and error responses for
   absence of notes; verify server-side authorization and write protections.
4. Test rollback on a failed event/note insert; verify browser data is neither
   uploaded nor modified on sign-in, and disabling the pilot leaves public
   evidence and browser practice intact. Exercise the approved data policies
   in staging before enabling real users.

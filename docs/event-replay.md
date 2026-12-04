# Delivery Event Replay

Choose **Event replay** in the Operations Lab. Use **Step one event** to advance
by one delivery attempt or **Play events** to run at 1×, 2× or 4×. Pause leaves
the current state intact. Reset resets only this demo. The example starts from
all-destination published Olist aggregates for March 6 and 7, 2018, plus the
existing Rio late-scan fixture. The receipt attempts and clock times are
simulated; this is not a live stream or a claim about actual arrival times.

1. The March 6 cohort enters the stream with four simulated missing Rio
   confirmations. The cutoff issues edition `2018-03-06:v1`: 42 of 217 Rio
   orders overdue, with Rio first in the threshold-qualified queue.
2. Two simulated receipt batches revise the evidence to 40 and then 38.
   Each new edition keeps the earlier snapshot and its queue. Duplicate
   attempts reuse the event ID and do not apply again, even when their
   received timestamp changes.
3. Select March 7 in **Inspect replay cohort** after playback. That date
   keeps its own 287-order cohort and 61 overdue Rio orders. It is not a
   revision of March 6.

The service is a pure browser reducer over a fixed chronological stream. Each
delivery attempt carries a received timestamp and an operating day. Receipt
batches separately record a simulated occurrence time. An event key with the
same payload is counted as a duplicate and ignored; a conflicting payload for a
used key is also ignored with a distinct log status. The exercise does not
persist beyond this browser run or amend the separate historical replay.
Listings are queue priorities before notification cooldown, not historical
notifications. Undisturbed states keep the previously exported flags; the
changed Rio state is reevaluated with the published threshold and its
exported baseline. Verify with `node --test tests/test_event_replay.cjs`.

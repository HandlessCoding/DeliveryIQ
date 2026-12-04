# Incident Workbench

The workbench starts from issued notifications in DeliveryIQ's published
historical replay. A date/state row which qualified but was suppressed by
cooldown is not an issued alert. The alert ID is `olist-issued:YYYY-MM-DD:ST`.
Its archived evidence never changes when an analyst acts.

1. Choose a historical alert, or open an issued alert from **Daily operations**.
2. Enter a practice alias and choose **Claim alert**. To hand it off before
   resolution, enter a new alias and choose **Reassign alert**.
3. Choose **Investigate**, **Monitor**, or **Dismiss**, write a short decision
   note, and choose **Record decision**. This resolves the practice case.
4. Inspect the oldest-first activity history, including timestamps in UTC.
   Reload the same browser on the same site to see the recorded decision again.

Aliases are limited to 40 characters, notes to 500, and each case to 40 history
entries (including its final decision). The site uses a versioned
browser-storage history; when available, browser Web Locks serialize edits
across tabs on the same origin. Without Web Locks, editing in one tab is
recommended. Changes from another tab can refresh the workbench.

This is a **single-browser practice tool**, not a shared queue or an
authenticated audit log. It never sends notifications, does not upload
analyst notes, and cannot survive site data being cleared or a browser/device
change. In a browser which blocks saving site data, or if an existing
history is corrupt, it shows a read-only warning rather than overwriting
anything. Don't enter real names, customer information, credentials, or
other private data.

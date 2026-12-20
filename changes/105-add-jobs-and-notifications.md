# Manual jobs and the notification centre (spec 0105)

What a user gets. Folded into the milestone's change note when the coordinator merges it.

### Added
- A notification centre (`/app/notifications`, linked from the account menu with the unread
  count): notifications are private to their person, who marks them read or deletes them.
- Station owners are told when a live stream stops producing minutes for 15 minutes (once per
  silence), and admins when the daily integrity check finds disagreements.
- The usage monitor can take its Realtime Database and Firestore figures from Cloud Monitoring
  instead of the console. The jobs start by hand and wait for their identity to be set up.

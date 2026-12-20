# Bring your own detector (spec 0098)

What a user gets. Folded into the milestone's change note when the coordinator merges it.

### Added
- Device types (`/app/device-types`): every detector description the user may read, with its
  status (Built in, Draft, Community, Under review, Verified), admin labels (Needs review,
  Deprecated) and the number of open reports; searchable and filtered by status.
- A device type's page: what it reads (fields, units, time, dead time), the status moves its viewer
  may make (the author publishes to the community, asks for review or withdraws; admins verify and
  label), a copy as a new draft, and a feedback thread where signed-in readers comment or report a
  problem and the author or an admin marks reports resolved. Every status change is recorded in the
  audit log.
- Describe a new detector (`/app/device-types/new`): paste or load sample lines; MuonHub detects
  the format, proposes the meaning and unit of every column, checks the result with the agent's
  own reader, and saves a draft. Publishing to the community is blocked while the check finds
  problems.

### Changed
- Signed-in users now read Community and Under review device types besides the published ones.

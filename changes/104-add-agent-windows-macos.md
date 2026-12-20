# The agent on Windows and macOS (spec 0104)

What a user gets. Folded into the milestone's change note when the coordinator merges it.

### Added
- The MuonHub agent records on Windows and macOS, with an installer for each: it starts with the
  computer, restarts by itself, and keeps its tokens readable only by the system and administrators.
- `muonhub-agent ports` lists the serial ports with their USB serial numbers; a detector configured
  as `usb-serial:<number>` is found again when it is plugged into another port.

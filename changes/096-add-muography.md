# Muography (spec 0096)

What a user gets. Folded into the milestone's change note when the coordinator merges it.

### Added
- A muograph can be added to a station as a device (assumed format until the real instrument is
  identified) and recorded by the agent, which uploads one summary per hour: tracks per direction,
  live time and quality counts. The raw hits stay on the station.
- Muography (`/app/muography`): from the virtual muograph or a muograph stream, the hits per plane,
  the side views of the tracks (simulation), the open sky against the flux model, and the
  transmission and opacity of a target per direction with their intervals.
- A feasibility and exposure calculator: how long a target of a given opacity must be observed for
  a chosen precision, with the planned geometry.

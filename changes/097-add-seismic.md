# Seismic channel (spec 0097)

What a user gets. Folded into the milestone's change note when the coordinator merges it.

### Added
- A seismic sensor can be added to a station as a device and recorded by the agent
  (`muonhub-agent sampled`). The raw samples stay on the station; MuonHub receives per-minute features
  and an event catalogue.
- The stream page of a seismic sensor shows its features per channel, how many complete minutes were
  stored, and the events of the range.
- Seismic channel (`/app/seismic`): a seismic sensor and a particle stream of the same station side by
  side, the minutes the seismic channel flags as suspect, and an exploratory test of association that
  is fixed before it runs and always says that it is neither a discovery nor an earthquake forecast.

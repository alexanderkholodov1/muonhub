# External data (spec 0100)

What a user gets. Folded into the milestone's change note when the coordinator merges it.

### Added
- Space weather (`/app/external`): a muon stream beside the planetary K index and solar storms
  (fetched from NOAA and NASA), or beside a file downloaded from NMDB neutron monitors, GFZ Kp or
  Kyoto Dst; decreases of the rate found on both; an exploratory correlation that accounts for
  autocorrelation; each source cited.
- A station without a network: minutes say whether their time came from GPS or a real-time clock,
  and `muonhub-agent bundle export` / `bundle import` carry its data on a USB stick to a connected
  machine, sealed by checksums, without duplicates.

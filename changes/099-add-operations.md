# Operations: admin area, usage monitor, account deletion (spec 0099)

What a user gets. Folded into the milestone's change note when the coordinator merges it.

### Added
- Admin area (`/app/admin`, admins only): usage and quotas, admins, audit log, review queue of
  device types, announcements. Its link appears in the account menu for admins.
- Usage and quota monitor: an admin records the figures shown in the Firebase console; MuonHub
  shows each one against its free limit (healthy, warning at 70 %, critical at 90 %), how many days
  a stored total lasts at its recent growth, the month's projected total for monthly counters, and
  the growth MuonHub expects from its active streams.
- Announcements: admins publish a notice for a time window; signed-in users see it under the
  header; an admin can end it early.
- Account deletion (`/app/account`): after typing their username, a user removes their profile,
  username and sign-in and leaves the stations shared with them. It is refused while they own a
  station, so no station's data is deleted this way, and while they are an admin.
- Feature flags: admins see in the admin area which flags the site reads (all off until published
  in Firebase Remote Config) with a link to publish them there.
- App Check: the site can prove it is MuonHub to the databases once its key is configured,
  protecting the free quotas from abuse.

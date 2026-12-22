# Station ownership lifecycle (spec 0106)

- A station changes owner only when the recipient accepts the offer; both sides can cancel it.
- An owner can delete a station and restore it for 30 days; the manual `purge` job then removes it.
- An account can always be deleted (except the last admin's), choosing for each station: offer it,
  leave it to MuonHub, or delete it.
- MuonHub keeps stations without an owner; admins find them one.

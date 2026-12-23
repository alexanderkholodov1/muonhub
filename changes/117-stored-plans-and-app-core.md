# The plan of a seismic analysis is stored, and the screens' logic has its own package

- Seismic channel: the plan of each analysis is stored before its data are read, with the time of the server,
  and nobody can change or delete it. It can cover days to come, and then shows that it was fixed before the
  data existed.
- Only the owner of a station can name it while it is public.
- What the screens compute and read is now in `@muonhub/app-core`, so a new design does not touch it.

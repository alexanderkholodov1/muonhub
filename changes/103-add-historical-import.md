# Historical import of detector files (spec 0103)

What a user gets. Folded into the milestone's change note when the coordinator merges it.

### Added
- `muonhub-agent import <file>` on a bound agent: imports a past detector file into a history
  stream of the agent's station. Reads the agent's own raw log, the v5 bridge's data files and
  plain detector logs (also gzip-compressed), through the same parser and minute aggregation as
  live data.
- Before uploading, it reports the file's span, sessions, complete minutes, discarded partial
  minutes and the upload's cost, and refuses a file that does not parse with the station's device
  type or that would exceed the free plan's daily writes. `--dry-run` stops there.
- Running the same command again resumes an interrupted upload, or does nothing once it is done.

### Changed from v5
- A time is never invented: a file without a time zone needs `--utc-offset`, and a log without its
  `--- Log started … ---` header needs `--start`.
- Partial first and last minutes are discarded, and data already on the server is never replaced.

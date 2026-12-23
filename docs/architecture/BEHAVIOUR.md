# What the backend answers

For whoever builds an interface on `DataProviderV2`. The full list of cases is the behaviour matrix,
[`packages/data-provider/src/v2/contract.ts`](../../packages/data-provider/src/v2/contract.ts), which
runs against the memory provider and against Firebase (spec 0113).

## Errors

Every failure is a `DataProviderError`; its `code` decides what the interface does.

| Code | It means | The interface |
|---|---|---|
| `invalid-argument` | What was typed is not valid; nothing was sent | Marks the field |
| `invalid-credentials` | Wrong email or password, without saying which | Says it so |
| `unauthenticated` | No session, or it ended | Asks to sign in, and keeps what was typed |
| `permission-denied` | Not allowed, **or it does not exist** | One message for both: "it does not exist or you cannot see it" |
| `not-found` | It does not exist | Says it so |
| `already-exists` | It was already done, perhaps by the first click | Shows what exists; not a failure |
| `conflict` | Somebody changed it meanwhile | Reloads and shows the new state |
| `rate-limited` | Too many attempts | Waits; no automatic retry |
| `unavailable` | No connection | Keeps what was typed; `retryable` is true |
| `outcome-unknown` | No answer: it may or may not be done | Reads again **before** offering to repeat |
| `cancelled` | The person closed the sign-in window | Shows nothing |
| `popup-blocked` | The browser blocked it | Says how to allow it |
| `invalid-data` | What is stored is damaged | Says so; the rest of the page goes on |
| `internal` | A defect of ours | Apologises; it is reported |

Firebase never tells somebody who may not see a thing whether it exists. The memory provider has no
permissions and answers `null` or `not-found` there: treat the three alike.

## Rules that hold everywhere

- **The caller makes the id** (`newStationId()`, …) once per form, not per click: repeating with the same
  id cannot create two.
- **A list** gives `items`, a `quarantine` with what could not be read (say how many), and `truncated`
  when there are more than it read.
- **Absent is not zero.** A missing minute, day or value is a gap. A minute with `n: 0` is a measurement.
- **A result with a `kind` or `status`** (opacity, open sky, correlations) has a value only when the data
  give one: show the reason otherwise.
- **After an interrupted change of a station,** `repairStation` finishes it; it can run on every visit of
  its owner.
- **An editor** may change a station's time zone, and its name only while it is not public. The rest of a station is
  its owner's.
- **The plan of a seismic analysis** is stored before its data are read, and what is run is what was stored. If it
  cannot be stored, read nothing. Its data can be read once its days have
  passed, by the server's clock (`serverNow`). Show "fixed before the data existed" only when `beforeData` says so.
- **Text is kept as written** (accents, emoji, markup): it is data, to be shown as text.

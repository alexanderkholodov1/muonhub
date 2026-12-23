# MuonHub v6 — Data model (contracts v2)

> **Status:** contracts implemented in `packages/shared/src/v2/` (spec 0083, M1 step 3), exported as
> the `v2` namespace of `@muonhub/shared`. The data layer that reads and writes these paths is M1
> step 6; the security rules are spec 0084. Terminology: ADR-004. Integrity rules: ADR-006.

## 1. Principles

- **Layer 0 — raw lines** stay in the agent's local SQLite (`RawLine`), never modified.
  Whoever records may also copy them to the cloud as compressed pieces, `streams/{id}/raw/{piece}`
  (`RawPieceSchema`, spec 0108), within the space of the station's owner (`stationStorage`,
  `storageUse`, `storageTotals`).
- **Layer 1 — canonical records** (minute records, day summaries, sessions) are deterministic from
  layer 0 and versioned (agent version, device-type version). Minute records are written once per
  (stream, minute); a recomputation is written under a new session/version, never over the old one.
- **Only complete minutes** become minute records — partial first/last minutes are discarded, as in
  v5; a dead-time counter reset inside a minute invalidates that minute. Both are counted in the
  session (`discardedPartialMinutes`).
- **Missing is not zero:** a quantity a device does not report is absent; an hour with no complete
  minute is absent from its day summary (a gap), never an entry with n = 0.
- **Series belong to streams**, never to stations: series are never nested under a station node.
- Every persisted document carries `schemaVersion: 2`.

## 2. Entities

| Entity | Schema | Notes |
|---|---|---|
| User | `UserSchema` | email private (owner-readable only) |
| Username claim | `UsernameClaimSchema` | one username per user |
| Institution | `InstitutionSchema` | optional grouping |
| Station | `StationSchema` | random id (20 characters from a 62-character alphabet, no uid); exact `location` private; `visibility` required, no default; `publicPrecision`; `experiment` when the place is an experiment (spec 0110) |
| Station member | `StationMemberSchema` | `editor` / `viewer` |
| Ownership transfer | `OwnershipTransferSchema` | random id, immutable |
| Public station | `PublicStationSchema` | projection for anonymous visitors; fields follow the precision; no personal data |
| Device type | `DeviceTypeSchema` | declarative format definition; built-ins `cosmicwatch-v2`, `cosmicwatch-v3x`, `munra` |
| Device | `DeviceSchema` | physical unit; carries `stationId`, geometry, saturation with unit |
| Assembly | `AssemblySchema` | positions/tilt of a station's devices (edited in M3) |
| Calibration | `CalibrationSchema` | versioned, append-only; each parameter has origin, uncertainty, lock |
| Stream | `StreamSchema` | random id (no uid; stream ids are publicly visible); `origin: "import"` marks a history stream filled from files (spec 0103) |
| Session | `SessionSchema` | end reasons incl. `storageError`, `clockStep`; time provenance; counters; `importOrigin` (format, file SHA-256, time anchor) for imported sessions |
| Minute record | `MinuteRecordSchema` | complete minutes only (§4) |
| Day summary | `DaySummarySchema` | one document per stream-day; hours present only with data |
| Live event / status | `LiveEventSchema`, `StreamStatusSchema`, `StreamStatusPublicSchema` | |
| Channel event / sample block | `ChannelEventSchema`, `SampleBlockSchema` | muograph / seismometer; not stored in M1 |
| Raw line | `RawLineSchema` | agent-local only |
| Access mirror | `StationAccessSchema`, `StreamStationSchema` | RTDB authorization mirror (spec 0084) |
| Admin, audit | `AdminEntrySchema`, `AuditEntrySchema` | audit append-only, defined action types; per-action `details` checked against the target's state (spec 0084 FR14; otherwise self-asserted) |
| Operations | `UsageReadingSchema`, `AnnouncementSchema` | readings create-only (admins), figures from the console or Cloud Monitoring; announcements readable by signed-in users, text immutable, only ended earlier (spec 0099) |

## 3. Paths

### Firestore

| Path | Content |
|---|---|
| `users/{uid}` | User |
| `usernames/{username}` | Username claim |
| `stations/{stationId}` | Station |
| `stations/{stationId}/members/{uid}` | Station member |
| `ownershipOffers/{stationId}` | Pending offer of a station; removed when accepted, declined or withdrawn (spec 0106) |
| `ownershipTransfers/{transferId}` | Ownership transfer (immutable), written by the recipient who accepts or by the owner who leaves the station to custody |
| `deviceTypes/{id}` (+ versions subcollection) | Device type |
| `devices/{deviceId}` | Device |
| `devices/{deviceId}/calibrations/{version}` | Calibration (append-only) |
| `assemblies/{stationId}` | Assembly |
| `streams/{streamId}` | Stream |
| `streams/{streamId}/sessions/{sessionId}` | Session |
| `streams/{streamId}/days/{YYYY-MM-DD}` | Day summary |
| `streams/{streamId}/plans/{sha256}` | Plan of a seismic analysis (append-only, spec 0115). `registeredAt` is a Firestore timestamp written by the server, not epoch ms; the data layer gives it as epoch ms |
| `publicStations/{stationId}` | Public station projection; `streams` lists the recordings whose minutes anybody may read (spec 0107) |
| `admins/{uid}` | Admin entry |
| `audit/{id}` | Audit entry |
| `usageReadings/{id}` | Usage reading (quota monitor; admins only) |
| `announcements/{id}` | Announcement (signed-in users read; lists ≤ 20) |

### Realtime Database (flat)

| Path | Content |
|---|---|
| `minutes/{streamId}/{ts13}` | Compact minute record (§5), write-once |
| `live/{streamId}/events/{pushKey}` | Live event, kept 10 minutes, pruned by time |
| `status/{streamId}` | Stream status |
| `statusPublic/{streamId}` | Public status (`lastSeenAt`, `agentOnline`) |
| `stationAccess/{stationId}` | Access mirror; `pendingOwner` is set or withdrawn by the owner and cleared by the recipient; their claim also drops `editors`/`viewers`. `ownerUid` is `muonhubCustody` for stations nobody owns and for deleted ones (spec 0106) |
| `admins/{uid}` | `true` for each Firestore admin; these rules cannot read Firestore |
| `streamStation/{streamId}` | `{stationId, since, history?}`, create-once; minutes with `ts < since` are rejected; `since` within 7 days of now, or from 2010 on for a history stream (`history: true`, spec 0103) |

Deleting a station: the mirror stays (its id must not be re-claimable), so the data layer first
removes the mirror's `editors`/`viewers` and sets `public: false`, then deletes the Firestore
station. List queries on `publicStations` and non-member lists of public day summaries carry
`limit <= 100`.

The public live "showcase" path is pending the M1 step-10 measurement (ADR-005 §6). No Cloud Storage.

## 4. Minute record and live time

| Field | Meaning |
|---|---|
| `ts` | start of the UTC minute (multiple of 60 000 ms) |
| `sessionId` | session that produced it |
| `n` | events in the minute (one line per event; event ids are used only for gap detection) |
| `coincidences?` | coincidence-flagged events (coincidence-capable devices only) |
| `amplitude?` | `{ mean, min, max, unit }` of the per-event amplitudes; absent when n = 0 |
| `liveSource` | `counter` · `tau` · `nominal` |
| `liveMs?` | live time; present for `counter` and `tau`, absent for `nominal` (uncorrected) |
| `deadMs?` | dead-time counter increment (only for `counter`) |
| `temperatureC?`, `pressureHpa?` | time averages; absent when not reported |
| `quality` | `{ eventIdGaps, clockAnomalies }` |

Live time with a cumulative counter (shared with spec 0085):
`deadMs = D(last line of this minute) − D(last line of the previous minute)` and
`liveMs = 60 000 · (1 − deadMs / Δt_device)`, where `Δt_device` is the device-clock span between the
same two lines.

Live time with a dead time per event d_i (MuNRa): `deadMs = Σ d_i` over the minute's events,
`liveMs = 60 000 − deadMs` (the minute has events, every event carries d_i, none exceeds 1 s;
otherwise `nominal`).

## 5. Compact RTDB key table

| Key | Field | Key | Field |
|---|---|---|---|
| `v` | schemaVersion (2) | `lm` | liveMs |
| `s` | sessionId | `dm` | deadMs |
| `n` | n | `t` | temperatureC |
| `c` | coincidences | `p` | pressureHpa |
| `am`, `an`, `ax` | amplitude mean, min, max | `qg` | quality.eventIdGaps |
| `au` | amplitude unit | `qc` | quality.clockAnomalies |
| `l` | liveSource (`c` / `t` / `n`) | | |

The record key is `ts` zero-padded to 13 digits, so lexicographic order is time order. Absent fields
are omitted. The round trip is lossless (property test over 10 000 generated records).

## 6. Budget estimates (to be measured in M1 step 10)

| Item | Estimate |
|---|---|
| Compact minute record | ≈ 100–150 bytes → ≈ 50–80 MB per stream-year in RTDB (1 GB total on Spark) |
| Day summary | 1 Firestore document per stream-day, ≈ 24 updates/day |
| Sessions and status | a few Firestore writes per stream-day; status heartbeats in RTDB |
| Dashboard reads | one day-summary read per day of range; minutes only for short ranges |

## 7. v5 → v6 field mapping (for the M7 migration)

| v5 (`profiles/{id}/sessions/{sid}/minutes/{ts}`) | v6 minute record | Notes |
|---|---|---|
| `ts` | `ts` | v5 minute starts; only complete minutes were saved in v5 too |
| `ec` (events in the minute) | `n` | count per minute |
| `cc` (coincident events) | `coincidences` | only when the device has the flag and the session was recorded live: for an uploaded file v5 counted every event as a coincidence; left out if not a whole number from 0 to `n` |
| `sm` / `sn` / `sx` (SiPM mV) | `amplitude.mean` / `.min` / `.max`, unit `mV` | absent when `ec = 0`; a minute with events and no credible amplitude is refused whole and counted in the report; a mean up to 0.05 mV outside its range (rounding in v5) is brought back to it |
| `tp` (°C, average) | `temperatureC` | left out if not credible or exactly 0, which v5 also wrote for an unreadable value; the minute stays |
| `pr` (Pa, average) | `pressureHpa` = `pr / 100` | left out if not credible; the minute stays |
| `d` / `dt` (average of the raw dead-time column) | — | not convertible to a counter increment; migrated minutes get `liveSource: "nominal"` (uncorrected) unless the raw lines exist |
| — | no `quality` | v5 did not check for gaps in the event ids or clock faults: absent means "not checked", never zero. The same holds for `quarantinedLines` and `eventIdGaps` of its sessions |
| `profiles/{id}` | station + device + stream | v5 profiles are split per ADR-004 |
| `realtime/{ts}` | not migrated | ephemeral by design |

The notes above describe sessions recorded live. For an **uploaded file** v5 also kept incomplete minutes
(the importer drops the ones next to a gap), and stored the last temperature and pressure of the minute,
not an average.

# MuonHub v5 inventory — data model, persistence, accounts, administration

Source: branch `origin/v5-production` only (read with `git show`, nothing checked out or executed).
`APP_VERSION = '5.4.2-rc'` (config.js:10); index.html loads scripts with `?v=5.4.4` (index.html:598-609).
References are `file:line` on that branch. Files in scope read in full: `public/js/session-manager.js` (876),
`profile-manager.js` (601), `data-manager.js` (322), `firebase-manager.js` (55), `db-admin.js` (531),
`auth.js` (1563), `database.rules.json` (46), `firebase.json` (35), `.firebaserc`. To complete the database tree,
I also read the parts of `serial-reader.js`, `upload-manager.js`, `config.js`, `ui-manager.js`, `chart-manager.js` and
`app-entry.js` that write or read the database. Those parts are marked "(outside scope, for the tree)".

Notation: "ms" means Unix epoch milliseconds, "s" means Unix epoch seconds. "Local" means the browser's local time zone.

---

## 0. Most important facts (read first)

1. **Units are mixed and the code depends on them**: minute keys use **s** (strings), `session.startTime`/`endTime`
   use **ms**, realtime keys and `realtime/*/ts` use **ms**, `latest.ts` uses **s**, `users/*/createdAt` uses **ms**,
   and the `meta.*_at` fields are ISO strings.
2. **Minute record fields** `ec, cc, sm, sn, sx, tp, pr, dt` are averages (not sums). They are rounded the same way
   by the live recorder (serial-reader.js:1158-1167) and by the session file upload (session-manager.js:583-594).
   The legacy UploadManager (upload-manager.js:124-133) uses a different `dt` and does not round `sn`/`sx` (see §3.4).
3. **Only complete minutes are stored**: the live recorder discards the first partial minute and the last one
   (serial-reader.js:600-606, 890-899).
4. **No session resume exists in v5.** Each start creates `session_${Date.now()}`, and a stop writes
   `endTime` + `status:'completed'`. No `onDisconnect` exists, so a crashed tab leaves `status:'recording'` (§4).
5. **Security rules**: `/profiles` has `.read: true` at the parent. RTDB rules cascade, so **every profile, including
   private ones and their sessions, can be read by anyone without logging in**. The per-profile read rules can never
   restrict anything (§2.2).
6. **`users/$uid` can be written by its owner**, so a logged-in user can write its own `role` (including `'admin'`)
   (database.rules.json:6). Admin status is decided only by `users/{uid}/role === 'admin'` (auth.js:5-6, 15-16, 1353).
7. **Duplicate "overwrite" during upload does not remove the old minutes**. Uploaded minutes go into a new session,
   so the same minute timestamp can then exist in two sessions (§4.6).
8. **The LEOPARD-TEST profile is not referenced anywhere in v5 code** (no match for `leopard-test`/`LEOPARD`
   in `public/js`). If it exists, it exists only as data in the database. Its ID would have to be a key under
   `/profiles` (the create flow lowercases IDs, §5.3, but an ID entered by hand on creation is used as typed).

---

## 1. Firebase project, hosting, connection

### 1.1 `.firebaserc`
```json
{ "projects": { "default": "munhub-1", "munra": "munra-1", "munhub": "munhub-1" } }
```

### 1.2 `firebase.json`
- Hosting site `munhub-lab`, public dir `public`, ignore `firebase.json`, `**/.*`, `**/node_modules/**` (lines 2-9).
- Rewrites: `/terminal.html` → `/terminal.html`, then `**` → `/index.html` (SPA fallback) (lines 10-19).
- Header: `**/*.@(js|css)` → `Cache-Control: max-age=31536000` (1 year) (lines 20-30). Cache busting depends on the
  `?v=5.4.4` query strings in index.html.
- `database.rules` = `database.rules.json` (lines 32-34).

### 1.3 Config constants (config.js, outside scope, for reference)
- `FIREBASE_CONFIG` (config.js:17-25): project `munhub-1`, `databaseURL: 'https://munhub-1-default-rtdb.firebaseio.com'`.
  The comment says the web apiKey is public, protected by the rules and API key restrictions.
- `DEFAULT_FIREBASE_URL = FIREBASE_CONFIG.databaseURL` (config.js:27).
- `PERF` (config.js:30-39): `MAX_CHART_POINTS 500`, `CHART_THROTTLE_MS 1000`, `TIME_AXIS_INTERVAL_MS 10000`,
  `CLEANUP_INTERVAL_MS 300000` (5 min), `REALTIME_RETENTION_MS 480000` (8 min), `REALTIME_LIMIT 5000`,
  `ADMIN_CACHE_TTL_MS 30000` (unused by auth.js, which has its own constant), `CHART_EDGE_BUFFER_MS 120000`.
- `FIELD_LABELS` (config.js:95-104): ec Events/min, cc Muons/min, sm/sn/sx SiPM Avg/Min/Max (mV),
  tp Temperature (°C), pr Pressure (Pa), dt "Dead Time (%)". The label says %, but stored `dt` is an average
  dead-time *fraction*, see §3.3.
- `GAP_THRESHOLD_MS = 120000` (config.js:127).
- Firebase JS SDK is **10.7.1 compat** (app, database, auth) loaded from gstatic (index.html:12-14).

### 1.4 FirebaseManager (firebase-manager.js)
- `init(url)` (21-47): `databaseURL = url || localStorage['munra_firebase_url'] || DEFAULT_FIREBASE_URL` (32).
  If an app already exists, it is deleted first, so that changing the database re-initialises (36-38). Then
  `firebase.initializeApp({...FIREBASE_CONFIG, databaseURL})` and `_db = firebase.database()`.
- localStorage access is wrapped in try/catch. Comment (23-25): *"localStorage can throw (private browsing,
  restricted in-app webviews, storage-partitioned mobile browsers) — that must not skip the catch below, or the
  connection status is left stuck at its initial "Connecting…" forever."*
- On error: `UIManager.setConnectionStatus('error','Connection failed')`, then rethrow (42-46).
- `getDb()` returns `_db` (50-52). The module is frozen.
- Startup (app-entry.js:33-34, outside scope): `FirebaseManager.init().then(() => ProfileManager.loadProfiles())`.
- User-level DB switch (ui-manager.js:103-118, outside scope): Settings has a "Default" or "Custom URL" choice. The
  chosen URL is saved to `localStorage.munra_firebase_url`, then `FirebaseManager.init(url)` and `loadProfiles()` run.
  There is no URL validation on this path.

### 1.5 localStorage keys (all files)
| Key | Written by | Meaning |
|---|---|---|
| `munra_firebase_url` | ui-manager.js:110, db-admin.js:508 | Active RTDB URL override |
| `munra_profile` | profile-manager.js:231, 549; removed 492 | Last selected profile ID |
| `munra_recent_profiles` | profile-manager.js:238-241, 551-552 | JSON array of profile IDs, most recent first, max **10** |
| `munra_language` | auth.js:204, 212 | `'es'` (default) or `'en'` |

---

## 2. Realtime Database tree

### 2.1 Full tree (every path used by v5 code)

```
/
├── users/
│   └── {uid}/                      Firebase Auth uid
│       ├── email        string     (auth.js:291, 503)
│       ├── displayName  string     (auth.js:292, 504; updated 709)
│       ├── role         'user' | 'admin'   (auth.js:293, 505; admin edit 818)
│       └── createdAt    number ms  (auth.js:294, 506)
│
├── profiles/
│   └── {profileId}/                key: free text, normally [a-z0-9_] (see §5.3)
│       ├── name         string     (profile-manager.js:302)
│       ├── visibility   'public' | 'private'  (302; toggles 477; admin 995). Missing = public
│       ├── ownerUid     string uid (307; admin 1020/1106)
│       ├── ownerEmail   string     (308)
│       ├── ownerName    string     (309: displayName or email)
│       ├── sharedWith/
│       │   └── {uid}:   'view' | 'edit'   (profile-manager.js:448; auth.js:1189, 1238)
│       ├── meta/
│       │   ├── name        string
│       │   ├── created_at  ISO string
│       │   ├── updated_at  ISO string  (only set at creation; never updated afterwards)
│       │   └── imported_at ISO string  (only on JSON import without name/meta, upload-manager.js:267)
│       ├── latest/                         overwritten ≤1×/s while recording
│       │   ├── ts        number **s**   (serial-reader.js:1252, "seconds for compatibility")
│       │   ├── sipm      number mV
│       │   ├── temp      number °C
│       │   ├── pressure  number Pa
│       │   ├── deadtime  number fraction (μs/1e6 of that event)
│       │   └── ec        number   events so far in the current (unsaved) minute
│       ├── realtime/                       only if "enableRealtime" is on during recording
│       │   └── {tsMs}/                     key = ms (Date.now() at parse time)
│       │       ├── ts         number ms  (indexed: ".indexOn": ["ts"])
│       │       ├── sipm, temp, pressure, deadtime, coincident
│       └── sessions/
│           └── {sessionId}/
│               ├── startTime  number ms
│               ├── endTime    number ms
│               ├── name       string
│               ├── status     'recording' | 'completed'
│               ├── meta/      (upload sessions only)
│               │   ├── uploaded_at   ISO string
│               │   ├── source_file   string (file name)
│               │   ├── total_events  number
│               │   └── total_minutes number
│               └── minutes/
│                   └── {minuteTs}/        key = **s**, a multiple of 60, as string
│                       ├── ec  int     events in the minute
│                       ├── cc  int     coincident (muon) events in the minute
│                       ├── sm  number  SiPM mean, mV, 1 decimal
│                       ├── sn  number  SiPM min, mV, 1 decimal (0 if none)
│                       ├── sx  number  SiPM max, mV, 1 decimal (0 if none)
│                       ├── tp  number|null  temperature mean °C, 1 decimal
│                       ├── pr  number|null  pressure mean Pa, integer
│                       ├── dt  number|null  mean dead-time fraction, 3 decimals
│                       └── (legacy UploadManager only: ts, ts_iso; see §3.4)
│
├── cmd_auth/                        written by auth.js:1500 (CMD linking, §7.8)
│   └── {code}/ { uid, email, displayName, role, tokenExpires (ms), linkedAt (ISO), linkedBy (uid) }
│
└── organizations/                   rules exist (database.rules.json:39-44); NO code reads or writes it
    └── {orgId}/ { owner, members/{uid} ... }
```

Session ID formats:
- Live recording: `session_${Date.now()}`, e.g. `session_1737300000000` (serial-reader.js:529).
- File upload (SessionManager and UploadManager): `YYYYMMDD_HHMMSS` in **local time** of the first minute
  (session-manager.js:723-728; upload-manager.js:137-138, 182-183). Fallback `upload_${Date.now()}` if no minutes
  (session-manager.js:725).

### 2.2 Security rules (database.rules.json), exactly what they allow

There is no root `.read`/`.write`, so every path not listed is **denied** (RTDB default).

**`/users`**
- `/users` `.read` (8): only if `auth != null` and `users/{auth.uid}/role === 'admin'`. Only an admin can list all users.
- `/users/$uid` `.read` and `.write` (5-6): `auth != null && (auth.uid === $uid || caller is admin)`.
  - Consequence: a user can read and write **its whole own record, including `role`**. Nothing (no `.validate`)
    stops self-promotion to admin.
  - A non-admin **cannot** read `/users` (the list) nor any other user's record. That breaks the share-by-email
    lookup for non-admins (§5.6).

**`/profiles`**
- `/profiles` `.read: true` (12). **Because read rules cascade, this grants read on the whole `/profiles` subtree to
  everyone, including unauthenticated callers.** The `$profileId` `.read` (15) and the `sessions/$sessionId`,
  `realtime`, `latest` `.read` rules (21, 28, 33) never take effect. Visibility `private` is therefore **only a UI
  filter** (auth.js:1294-1321), not access control. The REST shallow read used by `loadProfiles` (§5.1) sends no
  auth token and depends on this.
- `/profiles/$profileId` `.write` (17): `auth != null && (ownerUid === auth.uid || sharedWith/{auth.uid} === 'edit'
  || caller is admin || !data.exists())`.
  - Any logged-in user can **create** a profile at a free ID. There is no validation that the new `ownerUid` equals
    `auth.uid`.
  - Owner, `edit`-sharer and admin can overwrite or delete the whole profile, including `ownerUid`, `sharedWith`
    and `visibility`. An `edit` sharer can therefore change ownership or sharing.
- `sessions/$sessionId` `.write` (22), `realtime` `.write` (29), `latest` `.write` (34): `auth != null && (owner ||
  edit-sharer || admin)`. These are redundant with the parent write, which already cascades.
- `realtime` `.indexOn: ["ts"]` (27). This index serves `orderByChild('ts')`.
- No `.validate` rules anywhere: field types and units are not enforced.

**`/organizations/$orgId`** (39-44): read for owner, member or admin. Write for owner, admin, or anyone authenticated
if the node does not exist. There is no `/organizations` code in v5.

**`/cmd_auth`**: **no rule**, so writes from `confirmCmdAuthCode` (auth.js:1500) are denied (§7.8).

### 2.3 Who writes and who reads each path

| Path | Writers | Readers |
|---|---|---|
| `users/{uid}` | auth.js loadUserData (296, auto-create), register (502), saveUserSettings (709 displayName), admin role (818), admin delete (1267) | auth.js loadUserData (284), admin list (776), share lookups (profile-manager 419/440; auth 1000/1085/1135/1218) |
| `profiles/{id}` metadata | ProfileManager.createNew (312 `set`), toggleVisibility (477), shareWith/removeShare (448/459), rename (543 copy, 546 remove), delete (489); auth.js admin save (995/1019), confirmEditOwner (1105), share modal (1189/1238/1254), deleteProfileAdmin (1279); UploadManager profile import (upload-manager.js:244, 268 `set` whole profile) | ProfileManager.loadProfiles (REST shallow + 7 child reads each); auth.js admin (848 whole `/profiles`); rename (541) |
| `profiles/{id}/sessions/{sid}` | serial-reader start (540 `set`), stop (611 `update`), minute save (1155/1174 `set`); SessionManager upload (683 `update` metadata + 709 batched `update`); UploadManager (146/191 `set`); SessionManager delete (241 `remove`) | DataManager child listeners (118-131); SessionManager list (46), download (183), duplicate check (612), verify (363-365) |
| `profiles/{id}/realtime/{tsMs}` | serial-reader saveRealtimeData (1208); deletions: serial-reader cleanup (1292-1299), DataManager startup cleanup (251-257) | DataManager `orderByChild('ts').limitToLast(5000)` (143-162) |
| `profiles/{id}/latest` | serial-reader updateLatestData (1250, throttled 1/s) | DataManager `.on('value')` (106-110) |
| `cmd_auth/{code}` | auth.js:1500 (denied by rules) and delayed remove 1516 | external CMD tool (not in this repo) |
| whole DB via REST | DbAdmin duplicate writes into the *destination* DB (382) | DbAdmin stats (139-159), duplicate source (366) |

---

## 3. Minute data and how values are computed

### 3.1 Live recording (serial-reader.js, outside scope, for the tree)
- Detector line format, from the comment at serial-reader.js:995-1013:
  `Event TimeStamp[ms] ADC1 ADC2 SiPM[mV] Pressure[Pa] Temp[C] DeadTime[us] Coincident COSMIC`, with the example
  `"270 111753 60 1881 0.9 76501.6 27.1 46100 0 COSMIC"`.
- Timestamp of a live event = `Date.now()` at parse time, not the detector clock (1036).
- Glued records are split on `COSMIC` followed by a digit (671-679). Comment: *"Detector sometimes omits \n between
  records"*.
- Comment at 873-874: *"ALL DATA IS PROCESSED — no filtering, no validation. Scientific data is NEVER discarded
  regardless of values."*
- Aggregation (1091-1120): `ec++`; `cc++` only if `coincident === 1`; SiPM sum, min and max; temperature, pressure
  and dead time averaged only over non-null values.
- Minute boundary: `nowMinute = floor(Date.now()/60000)`. When it changes, the previous minute is saved (key
  `currentMinute*60` in s) unless it is the first partial minute (890-901).
- **The first partial minute is discarded** (892-895). **The last partial minute is discarded on stop** (600-606).
  Comment: *"DISCARD partial minute data — only complete minutes are scientifically valid. A partial minute would show
  artificially low event counts (e.g., 30 events in 20 seconds looks like 30/min instead of ~90/min), misleading
  researchers."*
- Minutes with `eventCount === 0` are not written (1150-1152). A minute with no event produces no record, which
  makes a gap.
- `saveMinuteData` uses `set` at `.../minutes/{s}` (1172-1174). Formulas (1158-1167): `sm = round(sum/ec*10)/10`;
  `sn`/`sx` = `round(x*10)/10`, or 0 if none; `tp = round(mean*10)/10` or null; `pr = round(mean)` or null;
  `dt = round(mean*1000)/1000` or null.

### 3.2 File upload (session-manager.js), see §4.5
Same keys and same rounding (583-594). Differences: `cc += coincident` adds the integer column value (528), where the
live path counts `=== 1`. `tp`, `pr` and `dt` use the `NaN` checks shown below.

### 3.3 Dead time unit
Each event's dead time μs is converted with `/1e6`, which the comment calls *"μs → ratio"* (session-manager.js:534;
serial-reader.js:1044 *"Convert μs → ratio (0-1) for storage"*). The minute `dt` is the **mean of the per-event
dead time in seconds** (labelled a fraction), not a fraction of the minute. `FIELD_LABELS.dt` says "Dead Time (%)".

### 3.4 Legacy UploadManager (upload-manager.js, outside scope; still reachable from Settings "Upload Session File")
- Writes `profiles/{p}/sessions/{YYYYMMDD_HHMMSS}` with `set({meta:{uploaded_at, source_file, total_events,
  total_minutes}, minutes})` (145-149). This **replaces** any session with the same ID. No `startTime`, `name` or
  `status` is written.
- Minute objects add `ts` and `ts_iso`, and use `sn`/`sx` unrounded and **`dt: Math.round(m.dtSum)`** (a rounded
  *sum*, not a mean) (124-133).
- JSON session upload (167-203): uses `ts` or `timestamp`, keyed by `ts`, and stores entries as given.
- Profile JSON import (222-273): `set`s whole profiles (single, chosen or "all"). Asks before overwriting an
  existing ID (264). If the import has no name or meta, it adds `name` and `meta:{name, imported_at}` (267).
- `exportAll` CSV (276-293), see §6.3.

---

## 4. Sessions

### 4.1 What a session is
A child of `profiles/{id}/sessions` holding metadata plus `minutes/`. The profile's history is the union of the
minutes of all its sessions (DataManager §8.2).

### 4.2 Start (serial-reader.js:509-586)
- Preconditions: connected (serial or WebSocket bridge), and a profile is selected.
- `sessionId = 'session_' + Date.now()`. Then `set({ startTime: Date.now() /*ms*/, name: 'Session ' +
  new Date().toLocaleString(), status: 'recording' })` (540-544).
- On PERMISSION_DENIED it rethrows a detailed message (*"This is NOT a serial port error — it is a Firebase database
  error"*, *"You are NOT LOGGED IN"*, *"Check that you own this profile or have edit permissions."*) (549-562).
- Logs *"First save will happen at the next minute boundary."* (568).
- The `enableRealtime` parameter (default false) decides whether per-event `realtime/` writes happen (920-922).
  Comment: *"Only write to Firebase if enableRealtime is ON (uses download bandwidth)."*
- Local realtime buffer: every parsed event goes to `DataManager.pushLocalRealtime` whatever `enableRealtime` is
  (907-918). There are no Firebase writes on that path.

### 4.3 Stop (serial-reader.js:591-627)
- `isRecording=false`, cancel the reader, discard the partial minute, then `update({ endTime: Date.now() /*ms*/,
  status: 'completed' })` (611-614).

### 4.4 Resume
- **There is no resume in v5.** No code reopens an existing session. A restart always creates a new
  `session_<ms>`.
- There is no `onDisconnect` or `beforeunload` handler anywhere in `public/` (grep). A tab that closes or crashes
  leaves `status:'recording'` and no `endTime`. The session list shows the status in amber (session-manager.js:101-102).

### 4.5 Session file upload (SessionManager, "Upload Session File" in the Sessions modal)
- Entry: `showSessionsModal` → "⬆ Upload Session File". The input accepts `.txt,.log,.csv,.json,.jsonl` (79), but
  the parser only handles whitespace-separated detector lines.
- Constants: `UPLOAD_BATCH_SIZE = 200` minutes per write; `LINES_PER_YIELD = 5000` lines before `setTimeout(0)` (21-22).
- Header comment (11-13): *"Files can be tens/hundreds of MB. The pipeline never loads the full text at once — it
  streams through a ReadableStream, aggregates by minute in O(1) memory, and uploads to Firebase in small batches."*
  On browsers without `file.stream`, it reads the whole file and simulates 5000-line chunks (421-438).
- **Phase 1, parse** (`_parseFile`, 405-603):
  - Header `^---\s*Log\s+started.*at\s+(\S+)\s*---$` (case-insensitive) sets `logStartDate`. `Log stopped` sets
    `logEndDate` (parsed, never used) (464-475).
  - These lines are skipped: lines that start with a letter, lines that contain `[`, `Event` or `TimeStamp`, lines
    shorter than 5 characters, and lines without a digit (478-479). Data lines are split on `[\t ]+` and need at
    least 7 columns (482-483).
  - Columns: `[1]` detector ms, `[4]` SiPM mV, `[5]` pressure Pa, `[6]` temperature °C, `[7]` dead time μs (or 0),
    `[8]` coincident int (or 0) (485-490). The line is skipped if detector ms or SiPM is NaN.
  - **Wall clock** = anchor + (detTs − firstDetTs), where the anchor is, in order: the `Log started` header date, else
    the date parsed from the file name (local midnight), else **today local midnight** (497-509).
    `_dateFromFilename` accepts `YYYY-MM-DD` or `D-M-YYYY` (731-739).
  - Minute key = `String(floor(wallMs/60000)*60)` in s (515).
  - The trailing buffer line is processed after the loop (554-580).
  - Progress bar: parse 0-48%, upload 50-95%, verify 97-100%.
- **Phase 2, duplicates** (300-329): reads **all** sessions of the profile (`_getExistingTimestamps`, 610-621) and
  counts the minute keys that already exist. If the check fails, it continues with an empty set (310-313).
  - The modal (`_askDuplicateResolution`, 624-668) shows "N of M minutes (P%) already exist". Options:
    **Keep UPLOADED data** (default: "Overwrite existing minutes with the new uploaded data"), **Keep EXISTING data**
    (skip duplicates), or **Cancel Upload**.
- **Phase 3**: with "keep existing", duplicate keys are filtered out (333-340). If nothing is left, it ends with
  *"Nothing to upload — all minutes already exist"* (343).
- **Phase 4, write** (`_uploadToFirebase`, 674-716):
  - `update` the session root first with `startTime` = first minute×1000 (ms), `endTime` = last minute×1000,
    `name: 'Upload ' + toLocaleString(start)`, `status: 'completed'`, and `meta {uploaded_at ISO, source_file,
    total_events, total_minutes}`.
  - Then `update({'minutes/{ts}': data, ...})` in batches of 200. The user can abort between batches
    (`_aborted`, "Cancel" button), which throws "Aborted by user" and leaves a partial session.
  - Because it uses `update`, an upload whose ID collides with an existing session merges into it.
- **Phase 5, verify** (360-377): re-reads `minutes` and compares the count. A mismatch only produces a warning.
- Then it closes and reopens the Sessions modal.

### 4.6 Duplicates: important behaviour
- With "Keep UPLOADED data", the uploaded minutes are written into the **new** session ID. The existing minutes in
  other sessions are **not deleted or changed**. "Overwrite" in the UI is therefore not literal: both copies remain.
  `DataManager._rebuildAllData` then contains **two points with the same timestamp** (one per session) (183-194).
- There is no duplicate check on the live recording path or in the legacy UploadManager.

### 4.7 Session list modal (`showSessionsModal`, 37-93)
- Reads all of `profiles/{id}/sessions` once, which includes all minutes. Sorted by `startTime` descending, newest
  first (53-57).
- Row (`_sessionRow`, 96-127): name (or session ID); status (default `'completed'`), amber if `recording`, else
  green; Start = `startTime`, else `meta.uploaded_at` (first 19 chars, `T`→space), else `—`; End; minute count;
  `meta.total_events` "events"; `File: meta.source_file`. Buttons: **Download** (format picker) and **Delete**.
- `_fmtDate` auto-detects s or ms (`ts < 1e12` → ×1000) (751-755).
- Reachable from Manage Profiles → "Sessions" (profile-manager.js:358), which is offered only to owners.

### 4.8 Delete session (234-249)
`confirm('Delete session "<name>"?\nAll minute data in this session will be permanently deleted.')`, then `remove()`
on `profiles/{p}/sessions/{sid}`, then the modal refreshes.

---

## 5. Profiles

### 5.1 Loading (`ProfileManager.loadProfiles`, profile-manager.js:30-96)
- Header comment (7-11): *"v4.8 BANDWIDTH OPTIMIZATION: loadProfiles() no longer downloads the entire 25 MB database.
  It uses REST ?shallow=true to get profile keys (~100 bytes), then per-profile reads of metadata fields only
  (~200 bytes each). Total: ~5 KB instead of 25 MB (5000× reduction)."*
- If there is no DB, it sets the status `'error','Not connected'`. Comment (33): *"Was silent — left the status badge
  on its initial "Connecting…" forever."*
- Step 1: `fetch(`${activeDbUrl}/profiles.json?shallow=true`)` **without an auth token**, with a 15 s AbortController
  timeout (41-52). Comment (43-44): *"A stalled mobile-network request must not hang forever with no feedback — a bare
  fetch() with no timeout can leave "Connecting…" stuck indefinitely."* If the response is not OK, it throws
  `Shallow query failed: <status>`.
- If the result is null: empty profiles, still `'connected','Connected'`. Comment (56): *"Connection succeeded,
  database just has no profiles yet — still "Connected"."*
- Step 2: for each key, in parallel, 7 `once('value')` reads of the child fields
  `['name','visibility','ownerUid','ownerEmail','ownerName','sharedWith','meta']` (66-87). Null fields are omitted.
  Errors containing `permission_denied` are skipped silently. Others are logged.
- When done: `_allProfiles = profiles` (metadata only), `_populateSelect()`, status `'connected','Connected'`. On any
  error: `'error','Error loading'`.
- Called at startup (app-entry), on every auth state change (auth.js:268, 277), after registration (532), after
  create, rename, delete and import, and after a DB URL change.

### 5.2 Listing, buckets and selection (`_populateSelect`, 99-156; `_populateTree`, 159-219)
- Filters with `canAccessProfile` (auth.js:1294-1321). Admin: all. No visibility or `'public'`: all. Otherwise
  logged in and (owner, or any `sharedWith[uid]` entry).
- Each entry: `name = profile.name || profile.meta.name || id`; `vis` (private, else public); `canWrite =
  canEditProfile` (auth.js:1326-1348: admin, owner, or `sharedWith[uid]==='edit'`).
- Buckets: mine (`ownerUid === uid`), shared (`sharedWith[uid]` truthy), pub (the rest), each sorted by name with
  `localeCompare`.
  - **Code fact:** `uid` comes from `window.currentUser?.uid` (104). auth.js declares `let currentUser` at top level
    (auth.js:11), which does **not** create a `window` property, and no code assigns `window.currentUser` (grep).
    So `uid` is always `null`, and every accessible profile lands in the **Public** bucket. "My Profiles" and
    "Shared" stay empty in the sidebar. The access filter and the `canWrite` badge still work, because they use
    auth.js functions.
- A hidden legacy `<select id="profileSelect">` gets options in mine → shared → pub order.
- The sidebar tree has sections `treeMyProfiles`/`countMine`, `treeShared`/`countShared`, `treePublic`/`countPublic`.
  Each item shows the name plus 🔒 (private) or 🌐, and ` 👁` when not writable (tooltip *"Read only — cannot record
  data to this profile"*). A section opens automatically if it has items. A click selects the profile and sets
  `statProfileName`.
- Default selection: saved `munra_profile` if accessible, else the first of mine, shared or pub (140-155).
- `selectProfile(id)` (230-234): saves `munra_profile`, `_trackRecent` (max 10, deduplicated, most recent first),
  `DataManager.subscribeToProfile(id)`.
- `filterProfiles(q)` (222-228): case-insensitive substring match on the displayed name, by hiding DOM items.

### 5.3 Creation (`showCreateModal` 245-282, `createNew` 284-326)
- Requires login (toast *"You must be logged in to create profiles"*).
- Fields: Profile Name (required, placeholder `e.g., COSMIC-2`); Profile ID (optional, *"Leave empty to
  auto-generate"*); Visibility (**default Private**, alternative Public).
- Auto ID: `name.toLowerCase().replace(/[^a-z0-9]/g,'_').replace(/_+/g,'_')` (290). An ID typed by hand is **used
  as typed** (trim only), with no sanitising, so it can contain uppercase letters.
- Uniqueness is checked only against the loaded `_allProfiles` cache (291). Message: *"A profile with this ID
  already exists"*.
- Write: `set` on `profiles/{id}` with `{ name, visibility, meta:{name, created_at: ISO, updated_at: ISO} }` plus,
  if logged in, `ownerUid, ownerEmail, ownerName (= users.displayName || email)` (301-312).
- Then, after 800 ms: close, `loadProfiles()`, and 400 ms later select the new profile.

### 5.4 Manage My Profiles (`showManageModal`, 329-401)
- Requires login. Lists **only profiles owned** by the user (`isProfileOwner`: `profile.ownerUid ===
  currentUser.uid`, auth.js:1360-1368). Admins do not see others' profiles here.
- Per row: name, `ID | Public/Private | Shared: n`. Buttons: **Sessions**, **Rename ID**, **Set PUBLIC/PRIVATE**,
  **Share**, **Delete**. Delete is disabled for the currently selected profile (*"Cannot delete selected"*).
- Empty state: *"No profiles owned. Create one first!"*

### 5.5 Visibility (`toggleVisibility`, 467-483)
Confirm text: *Make "X" PUBLIC? Anyone can view it.* or *Make "X" PRIVATE? Only you and shared users can see it.*
Then `set` `profiles/{id}/visibility` and re-render. (The read rules do not enforce privacy, §2.2.)

### 5.6 Sharing
- ProfileManager (`shareWith`, 432-455): input "email or username" and access **View Only** (`view`) or
  **Can Edit** (`edit`). It reads the **whole `/users` node**, matches `u.email === input || u.displayName === input`
  exactly (case-sensitive, first match), then `set` `profiles/{id}/sharedWith/{uid} = 'view'|'edit'`.
  If no user matches: *"User not found. Must register first."* Any exception: toast *"Error sharing"*.
  - Per the rules, reading `/users` needs admin, so **for a non-admin owner this read is denied and sharing fails**
    with "Error sharing".
- `_loadSharedList` (410-430) reads `users/{uid}` for each sharer to show the name. For non-admins those reads are
  denied and the entries are skipped silently, so the list may appear empty even when `sharedWith` has entries.
- `removeShare` (457-464): `remove` of `sharedWith/{uid}`.
- No email is sent on sharing. "Invite" is only a DB write.
- auth.js also has an older share modal (`openShareProfileModal` 1124-1200, `sendShareInvite` 1207-1250,
  `removeShareAccess` 1252-1261) with the same lookup. It can also change access per user through a select
  (1184-1195; the success toast wrongly says `visibilityUpdated`). These are exported on `window` (1546-1549).
  No caller was found in the files in scope.

### 5.7 Rename ID (`showRenameModal` 501-526, `executeRename` 528-560)
- Warning: *"All data migrates to the new ID. Old ID is deleted."*
- New ID is sanitised: `trim().toLowerCase().replace(/[^a-z0-9_]/g,'_').replace(/_+/g,'_')`. It must not be empty,
  must differ from the current ID, and must not be in the cache. A confirm follows.
- Steps: read the whole old profile (all sessions, minutes and realtime), `set` it at the new ID, verify that it
  `exists()`, then `remove` the old ID. Ownership and sharing are copied as they are.
- If the renamed profile is the current one, `munra_profile` is updated. Recent IDs are rewritten in
  `munra_recent_profiles`. The live DataManager subscription is **not** moved; `loadProfiles()` reselects later.

### 5.8 Delete (`deleteProfile`, 486-498)
`confirm('Delete "<name>" (<id>)? All data will be lost!')`, then `remove` `profiles/{id}`. If the profile was
current: `DataManager.disconnect()` and remove `munra_profile`. Then `loadProfiles()`. Admin delete is in §7.5.

### 5.9 LEOPARD-TEST
Not present in the v5 code or v5 commit messages. The only "Leopard" references are the lab credit and contact
address in index.html:346-355. A raw detector log `19-01-2026-Leopard` was committed once (commit e93493f, 332,159
lines, tab-separated `Event ms ADC1 ADC2 SiPM Pressure Temp DeadTime Coinc COSMIC`) and is no longer in the v5 tree.
Any LEOPARD-TEST behaviour lives in the database contents, not in the code.

---

## 6. Downloads and exports

### 6.1 Per-session download (`showDownloadOptions` 134-174, `downloadSession` 176-228)
A popup offers three formats. The session is read once, minutes are sorted by timestamp, and the file name is
`munhub_{profileId}_{sessionId}.{ext}`. Toast: `Downloaded N minutes (FMT)`. If there are no minutes: *"Session has
no data"*.
- **CSV** (`text/csv`, default) (208-214). Header:
  `Timestamp,DateTime,Events,Muons,SiPM_Avg,SiPM_Min,SiPM_Max,Temperature,Pressure,DeadTime`.
  Rows: `ts` (s), `ISO(ts*1000)`, then `ec,cc,sm,sn,sx,tp,pr,dt`. Missing values (`??`) give an empty cell.
  The order is SiPM before Temperature.
- **Raw Log** (`.log`, text/plain) (193-197): one `JSON.stringify({ts, ...minuteFields})` per line (JSONL).
- **Serial Format** (`.txt`) (198-205): tab-separated `ec cc sm sn sx tp pr dt` with no header; missing values
  become `0`. The comment calls it *"tab-separated like detector output"*, but it is the per-minute aggregate, not
  the detector event format.

### 6.2 Chart CSV (chart-manager.js:976, outside scope)
File name `munhub_{source}_{YYYY-MM-DD}.csv`.

### 6.3 Export All Data (UploadManager.exportAll, upload-manager.js:276-293, outside scope)
Uses `DataManager.getAllData()`, which holds all minutes of all sessions of the current profile.
Header: `Timestamp,DateTime,Session,Events,Muons,Temperature,Pressure,SiPM_Avg,SiPM_Min,SiPM_Max,DeadTime`.
**The column order differs** from the session CSV: Temperature and Pressure come before SiPM, and there is a Session
column. Values use `||''`, so **zeros export as empty cells**. File name
`munhub_export_{profile}_{YYYY-MM-DD}.csv`.

---

## 7. Authentication and administration (auth.js)

### 7.1 Providers and init
- **Email/password only** (`signInWithEmailAndPassword` 466, `createUserWithEmailAndPassword` 499). There are no
  OAuth providers, no email verification and no MFA (grep found none).
- `initAuth` polls every 200 ms until `firebase.apps.length`, then `firebase.auth()` and `onAuthStateChanged`
  (229-248). It is started from `DOMContentLoaded` + 150 ms (1560-1563).
- Auth persistence is the SDK default (local).
- **`auth` is bound to the first app instance.** After a database switch (`firebase.app().delete()` +
  re-initialisation, §1.4), `auth.js` still holds the old `firebase.auth()`. Its `firebase.database()` calls use the
  new default app.

### 7.2 Auth state (`handleAuthStateChanged`, 250-280)
- Ignored while `isRegistering` is true. Comment: *"Flag to prevent race condition"* (13, 496).
- Logged in: `loadUserData(uid)` → `updateUIForLoggedInUser` → `ProfileManager.loadProfiles()`.
- Logged out: clears `currentUserData`, hides UI, reloads profiles. Comment: *"Reload profiles to show only public"*.
- `loadUserData` (282-303): reads `users/{uid}`. If missing, **auto-creates** `{email, displayName: auth displayName
  || email local part, role:'user', createdAt: ms}`. On error it returns `{role:'user'}`.

### 7.3 Roles and admin detection
- Header (5-6): *"SECURITY: Roles are stored in Firebase database, NOT hardcoded. To make a user admin, set their role
  in Firebase: users/{uid}/role = 'admin'"*. Lines 15-16: *"REMOVED: Hardcoded ADMIN_UID - roles are now read from
  database only. To set up initial admin: Manually set users/{uid}/role to 'admin' in Firebase Console"*.
- Two roles exist: `'user'` and `'admin'`. Admin = `currentUserData.role === 'admin'` (`isUserAdmin` 1353,
  `window.isAdmin` 1534).
- What admins get in the UI: the Admin Panel button (333-337), seeing all profiles (`canAccessProfile`), editing all
  (`canEditProfile`). In serial-reader, admins also see public profiles as recordable targets (1392).
- UI for logged-in users (308-352): user menu with name, email, avatar initial and role badge; Add/Manage profile
  buttons; serial terminal button. Guests see none of these (354-373).

### 7.4 Account flows
- **Register** (476-540): Display Name is required, password must match the confirmation, and Firebase enforces
  min 6 characters. It creates the auth user, **then writes `users/{uid}` = {email, displayName, role:'user',
  createdAt}**, then `updateProfile({displayName})`, sets the local state, updates the UI and reloads profiles.
- **Login** (458-473). **Logout** (428-438) `auth.signOut()`.
- **Forgot password** (543-558): `auth.sendPasswordResetEmail(email)`. This is the **only email v5 sends** (Firebase
  template). Toast *"Password reset email sent"*.
- **User Settings** (653-725): edit Display Name (required) through `updateProfile` and `users/{uid}/displayName`,
  and the language (es/en). The email is shown as *"cannot be changed"*. There is no password change, no account
  deletion and no email change in the UI.
- Error messages are bilingual (636-648): email-already-in-use, invalid-email, user-disabled, user-not-found,
  wrong-password, weak-password *"(min 6 chars)"*, too-many-requests, invalid-credential; default *"An error occurred
  / Ocurrió un error"*.
- i18n (19-224): `en`/`es` dictionaries, default **`es`**, `t(key)` falls back to en and then to the key. It applies
  to `[data-i18n]` elements.

### 7.5 Admin Panel (737-1033)
- `openAdminPanel` refuses non-admins with *"Access denied"* (738-741). It loads users and profiles in parallel.
- Cache: `ADMIN_CACHE_DURATION = 30000` ms (735). `adminCacheTime` is set only by the users load (779). The profiles
  cache reuses it and never sets it (850). Role change and profile save reset the cache.
- **Users tab** (763-833): reads all of `/users`, sorted by email. Columns: email, displayName, role select
  (user/admin), action.
  - The row is disabled ("Protected") if it is self (`uid === currentUser.uid`) or if `user.role==='admin' &&
    currentUserData.role!=='admin'`. The second condition is always false inside the panel.
  - Role change: `set users/{uid}/role`. On failure the select is reverted.
  - **Delete user** (1263-1273): confirm, then `remove users/{uid}`. It **deletes only the DB record**, not the
    Firebase Auth account. On the user's next login `loadUserData` recreates the record as `role:'user'`. The user's
    profiles are untouched.
- **Profiles tab** (835-1033): reads the **whole `/profiles`** node (all sessions and minutes, which is heavy).
  Sorted by name. Columns: name, owner (`ownerName || ownerEmail || 'Unassigned'`), visibility (select disabled until
  Edit), actions Edit / Save / X / Delete.
  - Edit: enables the visibility select and replaces the owner cell with an input (*"Enter new owner email/username
    or leave empty"*).
  - Save (971-1033): confirm with a `[WARNING]` summary, then **writes visibility first**. If an owner was entered,
    it looks it up in `/users` (exact email or displayName) and `update`s `{ownerUid, ownerEmail, ownerName}`. If
    the owner is not found, the toast says "User not found" but the visibility is already saved. `sharedWith` is not
    changed.
  - Delete (1275-1289): confirm, `remove profiles/{name}`, reload both the admin list and the main profiles.
- **Database tab**: `DbAdmin.renderPanel()` (600-602), see §7.7.
- Separate Edit Owner modal (`showEditOwnerModal`/`confirmEditOwner`, 1038-1119): same lookup and update. It is
  exported on `window`; no caller was found in scope.

### 7.6 Permission helpers exported to `window` (1529-1557)
`canAccessProfile`, `canEditProfile`, `isProfileOwner`, `getCurrentUser`, `getCurrentUserData`, `isAdmin`,
`isLoggedIn`, `t`, `setLanguage`, `currentLanguage`, `isUserAdmin`, plus the modal handlers and the CMD functions.
Not exported: `currentUser` itself (see §5.2).

### 7.7 Database administration (db-admin.js)
- `FREE_TIER` (17-22): STORAGE_MB 1024, DOWNLOAD_GB 10/month, DOWNLOAD_DAY_MB 360, CONNECTIONS 100. Displayed as
  "Firebase Free Tier (Spark Plan)".
- Auth for REST (26-43): comment *"Auth Token Helper (fixes 401 on secured DBs)"*. It appends `?auth=<ID token>` when
  a user is logged in. `_authQuery` is a no-op leftover.
- Active URL: `localStorage.munra_firebase_url || DEFAULT_FIREBASE_URL` (47-49). The panel shows a "CUSTOM" badge and
  the default URL when they differ.
- **Stats** (`loadStats`, 128-266): shallow read of the root keys, then **a full download of every top-level node**
  via REST (`/{key}.json`) to measure its byte size with `Blob(text).size`. It counts profiles, sessions, minutes,
  realtime entries and users. Cards: Total Storage (MB of 1024 with bar), Profiles (+sessions), Minutes, Realtime,
  Users; a per-node breakdown sorted by size with %. Bar colours: >80% red, >50% amber, else green. Note shown:
  *"Download and connection metrics are only visible in the Firebase Console. Storage is estimated from data size."*
  Retry button on error.
- **Duplicate Database** (280-402): destination URL must start with `https://` and contain `firebaseio.com`, so
  regional `firebasedatabase.app` URLs are rejected. Two confirms. It reads the whole source via REST (`/.json`,
  comment *"avoids SDK bandwidth counting"*), creates a secondary app `duplicateDest_<ms>` with the same config and
  the destination URL, then `set`s each top-level node in turn (progress 20→95%), then deletes the app. The source is
  not modified. The secondary app has no signed-in user, so the destination rules must allow unauthenticated writes.
  The warning box in the UI says: *"Security rules on the destination must allow writes"*.
- **Change Root Database URL** (405-511): the same URL validation; you must type `CHANGE DATABASE` exactly; a
  "Test Connection" button does a shallow REST GET and lists the top-level keys; a final `window.confirm`. Then
  `localStorage.munra_firebase_url = newUrl` and `location.reload()` after 1 s.
  - The UI text says it *"Affects all users and all terminals"* (116). In code it **only changes this browser's
    localStorage**. Other users and terminals are unaffected unless they change their own setting. The modal text
    (415-416) says *"This affects the current session. Other users and terminals must reconnect."*

### 7.8 CMD linking (1371-1526)
- `generateCmdToken` (1379-1392): `btoa("uid:email:role:expiresSec")` with expiry now + 24 h in **s**. It is
  **unsigned**, just base64.
- `showCmdLinkModal` (1397-1460): Option 1, copy the token; Option 2, enter a code shown by the CMD tool. Warning:
  *"Token expires in 24 hours. Keep it secure!"*
- `confirmCmdAuthCode` (1480-1526): `set cmd_auth/{code}` = `{uid, email, displayName, role, tokenExpires:
  now+24h (ms), linkedAt ISO, linkedBy uid}`, then a `setTimeout` removes it after 5 min (only while the tab stays
  open). **No rule covers `/cmd_auth`, so this write is denied** under the deployed rules (§2.2).
- `copyCmdToken` uses `document.execCommand('copy')`.

---

## 8. Historic data: loading, live data and downsampling (data-manager.js)

### 8.1 Subscription (`subscribeToProfile`, 93-163)
Header comment (9-15): *"v4.8 BANDWIDTH OPTIMIZATIONS: Sessions: child_added/changed/removed instead of value
listener (avoids re-downloading ALL sessions on every minute save). Realtime: child_added instead of value listener
(avoids re-downloading 500+ entries on every new event). pushLocalRealtime: time-based cleanup (8 min) not count-based.
cleanupAllRealtime removed — only current profile cleaned."*
- `_unsubscribe()` calls `.off()` on latest, sessions and realtime, and clears the rebuild timer. It resets
  `_sessionsData` and `_allData`.
  **It does not reset `_realtimeData`, `_hasRealtimeData` or `_latestData`** (only `disconnect()` does, 278-286),
  so the previous profile's realtime points stay in the buffer after a switch.
- `latest`: `.on('value')`. If present, `_updateLiveStatus`: age = `now/1000 − latest.ts` (s). <120 s → "LIVE";
  <3600 s → "Nm ago" (connected); otherwise "Nh ago" (error state) (197-206).
- `sessions`: `child_added`, `child_changed` and `child_removed`, each storing or deleting **the whole session value**
  (all its minutes) in `_sessionsData`, then `_scheduleRebuild()`. A new minute fires `child_changed` with the whole
  session again (the comment claims "only new/changed data", but the payload is the whole changed session).
- `_rebuildAllData` (183-194), debounced **150 ms** (`_REBUILD_DEBOUNCE_MS`, 36): flattens every session's minutes
  into `{timestamp: parseInt(key) /*s*/, session: sessionId, ...minuteFields}` sorted ascending, then `_notify()`.
  **The full history of all sessions is loaded at once**: there is no time-window query and no paging.
- `realtime`: first `_cleanupStaleRealtime` (248-262) deletes the entries with `ts <= now − 8 min`
  (`orderByChild('ts').endAt(cutoff)`, multi-path `update` of nulls). Errors are ignored. Comment: *"Cleanup stale
  realtime records left over from crashed/unclosed sessions. Runs once on profile load, silently, so orphaned data
  never accumulates."* and *"non-critical, ignore permission errors on read-only profiles"*. So **any viewer with
  write permission triggers deletes**.
  Then `orderByChild('ts').limitToLast(5000)` `child_added` pushes into `_realtimeData` and `_notifyRealtime()`;
  `child_removed` on the same query removes by `ts` match. Comment (134-136): *"OLD: .on('value') re-downloaded ALL
  500 entries on every new event → at 11 events/sec that's ~550 entries * 50 bytes * 11/sec = 300KB/sec!"*
- `isRealtimeExpired()`: there is realtime data and the last `ts` is older than 8 min (59-64).
- `pushLocalRealtime(point)` (293-302): push, then drop entries older than 8 min from the front. Comment: *"Uses
  TIME-BASED cleanup (8 min) instead of count-based. This ensures 5m charts always have enough data regardless of
  event rate."*
- `getStorageStats()` (265-275): total minutes over the sessions, realtime count, connected flag.

### 8.2 Realtime write-side retention (serial-reader, outside scope)
- Prune-on-write is throttled to once per `CLEANUP_INTERVAL_MS` (5 min) (1218-1226). Comment: *"Tying the prune to the
  incoming data flow (not only a background timer, which browsers throttle) is what keeps realtime from growing
  without limit and overrunning the free-tier database."*
- A periodic cleanup starts `REALTIME_RETENTION_MS` (8 min; the comment wrongly says "5 minutes") after recording
  starts, runs every 5 min, and does a final pass 1 min after stop (1567-1600).

### 8.3 Downsampling (`DataManager.downsample`, 209-245)
- **LTTB** (Largest-Triangle-Three-Buckets) with x = `timestamp` and y = **`ec` only** (`|| 0`). It always keeps
  the first and last points, and returns the input unchanged if `length <= targetPoints`.
  `bucketSize = (n−2)/(target−2)`.
- Call site (chart-manager.js:427-428): applied when `chartData.length > PERF.MAX_CHART_POINTS` (**500**), **after**
  gap markers are inserted (gap > `GAP_THRESHOLD_MS` 2 min → marker `{timestamp: t+1, isGap:true}`, 414-425). Gap
  markers count as `ec=0` in the LTTB and can be dropped or selected. Every series (SiPM, temperature and so on) is
  downsampled using the indices chosen for `ec`.

---

## 9. Limits and constants (summary)

| Constant | Value | Where |
|---|---|---|
| Upload batch | 200 minutes per `update` | session-manager.js:21 |
| Parse yield | every 5000 lines | session-manager.js:22 |
| Profile key fetch timeout | 15 s | profile-manager.js:46 |
| Recent profiles | 10 | profile-manager.js:241 |
| Rebuild debounce | 150 ms | data-manager.js:36 |
| Realtime query | `limitToLast(5000)` | config PERF.REALTIME_LIMIT |
| Realtime retention | 8 min | config PERF.REALTIME_RETENTION_MS |
| Realtime prune interval | 5 min | config PERF.CLEANUP_INTERVAL_MS |
| `latest` write throttle | 1 s | serial-reader.js:1243-1246 |
| Max chart points (LTTB) | 500 | config PERF.MAX_CHART_POINTS |
| Gap threshold | 2 min | config GAP_THRESHOLD_MS |
| LIVE threshold | <120 s; minutes <3600 s | data-manager.js:199-205 |
| Admin cache | 30 s | auth.js:735 |
| CMD token / cmd_auth expiry | 24 h; code removed after 5 min | auth.js:1386, 1498, 1520 |
| Free tier shown | 1024 MB, 10 GB/mo, 360 MB/day, 100 conns | db-admin.js:17-22 |
| Password min | 6 (Firebase) | auth.js:643 |
| Auth init poll | 200 ms; start +150 ms after DOMContentLoaded | auth.js:235, 1562 |
| Profile create → reload delays | 800 ms then 400 ms | profile-manager.js:315-321 |
| Rename → reload delay | 1200 ms | profile-manager.js:556 |
| Change-root reload delay | 1000 ms | db-admin.js:510 |

---

## 10. Other code facts worth preserving or deciding on (descriptive only)

- `_esc` in session-manager.js escapes `<`, `>` and `'` for HTML (757). `_esc` in profile-manager.js escapes only
  for JS string literals (581). Profile names are inserted unescaped in Manage Profiles (354) and in the admin tables
  (auth.js:797-798, 867, 869).
- The SessionManager progress overlay uses z-index 10001. The UploadManager overlay uses 10000.
- `showDownloadOptions` relies on the global `event` (138) to position itself.
- Creation does not set `ownerUid` when logged out, but the UI blocks logged-out creation (246-249), and the rules
  require auth.
- `meta.updated_at` is never refreshed after creation.
- `deleteSession` and `deleteProfile` use `confirm()`. Admin profile delete and user delete use `confirm()`. Change
  root DB needs typed confirmation plus `confirm`. Duplicate DB needs two confirms.
- `subscribeToProfile` does no access check: it reads whatever the rules allow, which is everything under `/profiles`.

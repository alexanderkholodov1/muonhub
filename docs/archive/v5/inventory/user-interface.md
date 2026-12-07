# MuonHub v5 (production) — user-facing inventory

Source of truth: branch `origin/v5-production`, read with `git show origin/v5-production:<path>`.
Files covered in full: `public/index.html` (611 lines), `public/js/chart-manager.js` (1098),
`public/js/app-entry.js` (454), `public/js/ui-manager.js` (168), `public/js/config.js` (127),
`README.md` (322), `CLAUDE.md` (85); `public/css/main.css` (966) skimmed.
Where a behaviour depends on a file outside this scope (data-manager, serial-reader,
session-manager, upload-manager, auth, profile-manager), the line is cited and marked
**[outside scope, checked only to explain a field]**.

Notation: `idx:N` = `public/index.html:N`, `cm:N` = `public/js/chart-manager.js:N`,
`ae:N` = `public/js/app-entry.js:N`, `ui:N` = `public/js/ui-manager.js:N`,
`cfg:N` = `public/js/config.js:N`, `css:N` = `public/css/main.css:N`, `RM:N` = `README.md:N`,
`CL:N` = `CLAUDE.md:N` (both of the v5 branch).

This is a description only; "Observed" notes state what the code does where it differs from labels
or documentation. No judgement on v6.

---

## 0. Versions, identity, dependencies

| Item | Value | Where |
|---|---|---|
| `<title>` | "MunHub — Cosmic Ray Data Platform" | idx:6 |
| meta description | "MunHub: Real-time cosmic ray muon detection, data visualization and storage platform. Part of the MuNRa international detector network." | idx:7 |
| Favicon | `favicon.svg` (also used as brand logo and About logo) | idx:8-9, 28, 301 |
| `APP_VERSION` | `'5.4.2-rc'`; `APP_NAME` `'MunHub'`; `APP_BUILD` `'Jul 2026'` | cfg:10-12 |
| Cache-busting query on every CSS/JS | `?v=5.4.4` | idx:20, 598-609 |
| About modal version text | "v5.0 · Feb 2026" (static, not from `APP_VERSION`) | idx:304 |
| Console on init | `MunHub ${APP_VERSION} — init complete` | ae:453 |
| Firebase SDK | compat 10.7.1: app, database, auth (CDN gstatic) | idx:12-14 |
| Chart.js | 4.4.1 UMD + chartjs-adapter-date-fns 3.0.0 (CDN jsdelivr) | idx:17-18 |
| Script load order (= dependency graph) | config, ui-manager, firebase-manager, data-manager, chart-manager, profile-manager, session-manager, upload-manager, db-admin, auth, serial-reader, app-entry | idx:598-609; CL:30-46 |
| Firebase config | project `munhub-1`, DB `https://munhub-1-default-rtdb.firebaseio.com`; comment: "The web apiKey is PUBLIC (shipped to the browser; protected by Firebase security rules + API key restrictions), not a secret." | cfg:15-25 |
| `DEFAULT_FIREBASE_URL` | = `FIREBASE_CONFIG.databaseURL` | cfg:27 |

Single page application: one HTML page (`index.html`) plus a separate standalone page
`terminal.html` (opened in a new tab from the detector modal, ae:386-387; not in this scope).

---

## 1. Screen layout (the single dashboard screen)

### 1.1 Top bar (`<header class="topbar">`, idx:25-134)

Left (idx:26-37):
- Brand: logo image, "MunHub", sub-title "Cosmic Ray Platform" (idx:27-31). Sub-title hidden below
  1250 px (css:126) and below 768 px (css:336).
- About button "i" (`#aboutBtn`, title "About MunHub") opens the About modal (idx:32; ae:104-109).
- Connection status pill `#connectionStatus`: dot + text, initial text "Connecting…" (idx:33-36).
  - States set by `UIManager.setConnectionStatus(status, text)` which sets class
    `status-indicator <status>` and the text (ui:23-27).
  - Default (no class) dot: warning/amber, pulsing animation 2 s (css:162-168, 171).
    `.connected` dot: success green, no animation; `.error` dot: danger red (css:169-170).
  - Texts actually used: "Connection failed" (`error`) when Firebase init or profile load rejects
    (ae:33-38); "Connected!"-style text only in the settings result box, not the pill.
    From `latest` age [outside scope, data-manager.js:196-206]: `< 120 s` → `connected` "LIVE";
    `< 3600 s` → `connected` "`N`m ago"; otherwise `error` "`N`h ago".
  - Comment explaining a past bug (ae:12-15): "localStorage can throw (private browsing, restricted
    in-app webviews, some mobile browsers) — guarded so a storage failure can't abort init before
    Firebase is even reached, which is what left the status badge stuck on "Connecting…"
    indefinitely on affected phones."
  - Comment (ae:30-32): ".catch() is required here: without it, a rejected init() (or a rejected
    loadProfiles() the .then() never even runs) is an unhandled rejection — invisible to the user —
    and the "Connecting…" badge never updates."
  - Status text hidden below 480 px (only the dot remains) (css:343).

Centre (idx:39-80):
- Time-range buttons `#timeButtons` (idx:40-55): `1m`(1) `5m`(5) `15m`(15, default `active`)
  `30m`(30) `1h`(60) `6h`(360) `12h`(720) `24h`(1440) `3d`(4320) `7d`(10080) `14d`(20160)
  `30d`(43200) `ALL`(all) `CUSTOM`(custom). Values are minutes. Same list in `TIME_RANGES`
  (cfg:88-92).
- Mobile `<select id="timeRangeMobile">` with the same 14 options, default 15 (idx:56-71); shown only
  ≤ 768 px while the buttons are hidden (css:337-338).
- View-mode switch: label "ACCURATE", checkbox toggle `#modeSwitch`, label "STACKED"
  (idx:72-79). Active label coloured with accent (css:240). Whole switch hidden ≤ 480 px (css:346).

Right (idx:82-133):
- "Profiles" button (folder icon) opens the profile side panel (idx:84-87; ae:117-121).
- "Detector" button `#serialTerminalBtn` (title "Connect Detector") — `display:none` by default,
  comment "hidden for guests" (idx:89-93); shown (`flex`) on login, hidden on logout
  [outside scope, auth.js:347, 372]. Opens the Connect Detector modal (ae:376).
- "Settings" button (gear) opens Settings modal; wired through a delegated document click listener
  (ae:300-302).
- Theme toggle `#themeToggle` with sun icon (shown in dark theme) / moon icon (shown in light theme)
  (idx:102-109; ui:43-47).
- "Login" button `#loginBtn` (accent style) — opens auth modal [auth.js:386]; hidden when logged in
  [auth.js:312].
- User menu `#userMenu` (hidden until logged in, idx:115): avatar letter (`?` default), display name,
  chevron; dropdown with e-mail, role badge (`user` default; `.role-admin` gets a gradient,
  css:765), "User Settings", "Admin Panel" (hidden unless role `admin` [auth.js:336]),
  "Logout" (danger style) (idx:116-131). Dropdown toggles with class `show` [auth.js:415].
- Button texts (`.action-text`) hidden ≤ 768 px — icons only (css:334).

### 1.2 Profile side panel (overlay drawer) (idx:136-179)

- Backdrop `#profileBackdrop` (semi-transparent, z 300) and `<nav id="profilePanel">` sliding in from
  the left: fixed, width 320 px, max 85vw, `transform: translateX(-100%)` → `.open` = 0, 0.25 s
  transition (css:362-386). Open with "Profiles"; close with × button, backdrop click, or Esc
  (ae:112-121, 429).
- Header "Profiles" + × (idx:139-142).
- Search box "Search profiles…" → `ProfileManager.filterProfiles(value)` on every input
  (idx:143-145; ae:129-130).
- Three collapsible tree sections, each with arrow ▶ (rotates 90° when open, css:434), coloured dot,
  label, count badge (initial 0) (idx:146-174):
  - "My Profiles" (accent dot, `#countMine`)
  - "Shared with Me" (warning dot, `#countShared`)
  - "Public Profiles" (success dot, `#countPublic`)
  - Clicking a section head toggles `.open` (ae:124-126). Bodies are hidden unless open
    (css:443-444). Sections auto-open when they have items [profile-manager.js:211].
  - Clicking an item marks it `.active` (accent left border), calls `selectProfile(id)` and writes the
    profile name into the stats-bar "Profile" field [profile-manager.js:199-206].
- Footer buttons: "+ New Profile" (`ProfileManager.showCreateModal()`), "Manage Profiles"
  (`ProfileManager.showManageModal()`) (idx:175-178; ae:334-335); both hidden for logged-out users
  [auth.js:342-343, 367-368].
- Hidden legacy `<select id="profileSelect">` kept "for backward compat with profile-manager";
  `change` → `ProfileManager.selectProfile` (idx:289-290; ae:330-331). Its value pre-selects the
  profile in the detector modal (ae:354-355).

### 1.3 Stats bar (idx:185-198)

| Label | Element | Value written | Source / transform | Where |
|---|---|---|---|---|
| Events/min | `#statEventsMin` | `d.ec ?? '--'` | `ec` of the **last minute record in the filtered window** (not the `latest` node) | cm:748 |
| Muons/min | `#statMuonsMin` | `d.cc ?? '--'` | `cc`, same record | cm:749 |
| SiPM Avg | `#statSipmAvg` | `${sm.toFixed(1)} mV` or `-- mV` | `sm` | cm:750 |
| Temp | `#statTemp` | `${tp.toFixed(1)} °C` or `-- °C` | `tp` | cm:751 |
| Pressure | `#statPressure` | `${(pr/100).toFixed(1)} hPa` or `-- hPa` | `pr` stored in Pa, divided by 100 | cm:752 |
| Last Update | `#statLastUpdate` | `new Date(timestamp*1000).toLocaleTimeString()` | minute key (seconds) | cm:753 |
| Profile | `#statProfileName` | profile name; initial "None" | set on tree-item click [profile-manager.js:205-206] | idx:192 |

- Initial placeholders are em-dashes: "—", "— mV", "— °C", "— hPa" (idx:186-191); the code's
  fallbacks use double hyphens "--" (cm:748-752).
- `_updateStats` returns without change when the filtered array is empty (cm:745), so the bar keeps
  the previous values.
- In the 1m view the stats bar is never updated (the 1m path returns before `_updateStats`, cm:350-353).
- In STACKED mode the "last record" is the last of the last-N records (see 3.3).
- Right side of the stats bar: three global buttons (idx:193-197):
  - `#globalTypeBtn` "Line + Dots" — cycles chart type on all chart slots (ae:158; cm:921-935). Label
    is set at init from slot 0's saved type (cm:104-109). Toast "All Charts: <type>".
  - `#globalColorBtn` "⚙ Colors" — opens the Colors & Style modal (ae:160, 209-271).
  - `#globalRtTypeBtn` "RT: Bar" — hidden unless the current range is 5 (ae:162-165); cycles the
    realtime-overlay chart type on all slots (cm:937-950). Toast "All RT: <type>".
- Mobile ≤ 768 px: stats bar wraps, smaller fonts (css:504-508).

### 1.4 Chart grid (idx:200-285)

- 4 slots `#chartPanel0..3`, each a `.chart-panel` with header (title + actions) and a
  `.chart-container` holding `<canvas id="chartCanvasN">`.
- Desktop: 2×2 grid, `grid-template-columns: 1fr 1fr; rows 1fr 1fr`, 3 px gaps, no page scroll
  (body `overflow:hidden` ≥ 769 px) (css:49, 512-522). Tablet 769-1024 px: 2 px gaps, smaller header
  fonts (css:524-526, tablet block near css:900+). Mobile ≤ 768 px: single column, grid scrolls,
  each panel `min-height:250px; height:290px`; page scrolls vertically (css:50, 528-548).
- Default slot sources: slot0 `events`, slot1 `sipm`, slot2 `temp`, slot3 `deadtime`
  (idx:202, 223, 244, 265; cm:22). Default titles "Event Rate", "SiPM Signal",
  "Temperature & Pressure", "Dead Time" (idx:204, 225, 246, 267).
- Per-panel header controls (identical in every slot, idx:206-217 etc.):
  1. Source `<select class="chart-source-select">`: Event Rate (`events`), SiPM Signal (`sipm`),
     Temp & Pressure (`temp`), Dead Time (`deadtime`), Terminal (`terminal`). `change` →
     `ChartManager.setSlotSource(slot, value)` (ae:133-135). Any source can go in any slot; the same
     source can appear in several slots.
  2. Chart-type button (polyline icon, title "Change chart type") → `cycleChartType(slot)`
     (ae:138-140). Toast "Chart: <label>" (cm:782).
  3. Colour button (circle icon, title "Color settings") → per-slot colour popup (ae:150-152, 168-206).
  4. Realtime-type button (bar icon, title "Realtime chart type"), hidden except in the 5m view
     (cm:913-918) → `cycleRealtimeChartType(slot)` (ae:141-143). Toast "RT: <label>" (cm:796).
  5. Download "↓" (title "Download data") → per-slot CSV (ae:144-146; cm:953-980).
  6. Info "i" (title "What is this?") → info popup (ae:147-149; cm:983-1004).
  All handlers call `preventDefault()` and `stopPropagation()`.
- Section title is changed to `SOURCE_LABELS[source]` on source change: "Event Rate", "SiPM Signal",
  "Temperature & Pressure", "Dead Time", "Terminal" (cm:41-47, 251-252).

---

## 2. Charts: data sources, fields, units, transformations

### 2.1 Common chart configuration (cm:119-237)

- Each non-terminal slot gets a Chart.js chart of base `type: 'line'` with per-dataset `type`
  overrides (cm:186-227, 826).
- `responsive: true, maintainAspectRatio: false`, `animation: { duration: 0 }`,
  `interaction: { intersect: false, mode: 'index' }` (cm:137-139).
- Legend: shown, position `top`, box width 12, padding 8, font 12, colour `COLORS.tick`
  (cm:141-144). Clicking legend entries uses Chart.js default (toggles dataset visibility); no
  custom handler.
- Tooltip title: if the point carries `realTime`, `new Date(realTime).toLocaleString()`, else
  `new Date(parsed.x).toLocaleString()` (cm:129-134). Tooltip body is Chart.js default
  (`<label>: <y>`), no unit formatting.
- X axis: `type: 'time'`, initial unit `minute`, display formats `second 'HH:mm:ss'`, `minute 'HH:mm'`,
  `hour 'HH:mm'`, `day 'MMM d'`; ticks colour `#7a8599`, font 12, `maxRotation 0`, `autoSkip`,
  `maxTicksLimit 8`; grid colour `rgba(224,230,240,0.06)` (cm:148-153; cfg:64-65).
- X-axis unit chosen on every render from the window width (cm:710-716):
  `≤ 5 min → second`, `≤ 60 min → minute`, `≤ 1440 min → hour`, else `day`. Note the `hour` format is
  `HH:mm` (no date), so 6h/12h/24h show times only; ≥ 3d shows `MMM d`.
- X min/max are forced to the window (cm:713-714).
- All times are rendered in the **browser's local time zone** (date-fns adapter defaults,
  `toLocaleString`). The Settings "Timezone" select has no handler anywhere (see 5.2).
- Y axis: ticks colour/size as above, grid colour as above, optional title (cm:154-158).
- Fonts: `TICK_SIZE = LEGEND_SIZE = AXIS_SIZE = 12` (comment "Larger Font constants", cm:87-90).
- Chart colours (ticks, grid, dataset colours) are fixed constants and do **not** change with the
  light theme (no theme hook in chart-manager).
- Dataset defaults from `ds()` (cm:162-181): `borderColor = color`, background = colour at 0.5 alpha,
  `tension 0`, `borderWidth 1.5`, `fill false`, `spanGaps false`, points off, `maxBarThickness 40`,
  `minBarLength 2`.
- Bars on a time axis: `x.offset = true` when any dataset is a bar (cm:720-724).
- Comment on past bug (cm:96-98): "NOTE: Do NOT set Chart.defaults.elements.point.radius = 0 here.
  Global defaults interfere with dataset-level pointRadius settings. Instead, _styleDatasetForType()
  fully controls point visibility per type."
- Comment (cm:230-232): "Apply chart type styling BEFORE creating the Chart instance. This ensures
  Chart.js resolves pointRadius/pointStyle from the dataset config at construction time — not patched
  after."

### 2.2 Minute-data point builders (used for every range except 1m) (cm:430-449)

```
pt  (d,f) → y = d.isGap ? null : (d[f] || 0)          // ec, cc, sm, sx, sn
ptN (d,f) → y = d.isGap ? null : (d[f] || null)       // tp, dt
ptP (d)   → y = d.isGap ? null : (d.pr ? d.pr/100 : null)  // pr (Pa → hPa)
x = d.timestamp * 1000   (minute key in seconds → ms; in STACKED = index*1000)
```

Observed consequences:
- Missing `ec/cc/sm/sx/sn` are plotted as **0**, not as gaps.
- `tp` or `dt` equal to exactly 0 are plotted as **null** (gap) because of `|| null`; likewise `pr`
  of 0 becomes null.
- Every point carries `realTime` (ms) for the tooltip.

### 2.3 Source "events" — Event Rate (cm:185-191, 466)

| Dataset | Label | Stored field | Transform | Colour |
|---|---|---|---|---|
| 0 | `Events/min` | `ec` (minute record) | none; missing → 0 | `#40c4aa` teal (cfg:46) |
| 1 | `Muons/min` | `cc` (minute record) | none; missing → 0 | `#f0c040` gold (cfg:47) |

- Y axis: **no title** (`commonOpts()` with empty label, cm:189).
- `ec` = number of events in the minute; `cc` = number of coincident events
  [serial-reader.js:1159-1160]. Counts per minute, not averages.
- Info text (cfg:108-111): "Counts of cosmic ray events and muon coincidences detected per minute.
  Events/min shows total particle detections. Muons/min shows coincidence-filtered muon candidates."

### 2.4 Source "sipm" — SiPM Signal (cm:192-202, 467)

| Dataset | Label | Field | Transform | Style | Colour |
|---|---|---|---|---|---|
| 0 | `Avg mV` | `sm` | none; missing → 0 | solid | `#5090e0` (cfg:48) |
| 1 | `Max mV` | `sx` | none; missing → 0 | `borderWidth 1`, dash `[3,2]` | `#e07050` (cfg:49) |
| 2 | `Min mV` | `sn` | none; missing → 0 | `borderWidth 1`, dash `[3,2]` | `#9070e0` (cfg:50) |

- Y axis title: `mV` (cm:200).
- Note dataset order is Avg, **Max**, Min (cm:196-198, 467).
- Info (cfg:112-115): "Silicon Photomultiplier (SiPM) voltage readings in millivolts. Shows average,
  minimum, and maximum signal amplitude per minute. Higher values indicate more energetic particle
  interactions."

### 2.5 Source "temp" — Temperature & Pressure (cm:203-219, 468)

| Dataset | Label | Field | Transform | Axis | Colour |
|---|---|---|---|---|---|
| 0 | `°C` | `tp` | none; 0/missing → null | `y` left, title `°C`, ticks coloured coral | `#e07050` (cfg:51) |
| 1 | `hPa` | `pr` | **÷ 100** (Pa → hPa); 0/missing → null | `y1` right, title `hPa`, ticks violet, no grid | `#9070e0` (cfg:52) |

- Dual Y axes (cm:214-215).
- Info (cfg:116-119): "Environmental sensor readings from the CosmicWatch detector. Temperature in °C
  and atmospheric pressure in hPa. These affect detector performance and can correlate with cosmic
  ray flux variations."

### 2.6 Source "deadtime" — Dead Time (cm:220-227, 469)

| Dataset | Label | Field | Transform | Colour |
|---|---|---|---|---|
| 0 | `Dead Time %` | `dt` | **none** (no × 100); 0/missing → null | `#d4a020` amber (cfg:53) |

- Y axis title: `%` (cm:225). `FIELD_LABELS.dt = 'Dead Time (%)'` (cfg:103).
- **Observed: the stored value is a ratio, not a percentage, for data recorded live.** The browser
  serial reader converts per-event dead time "μs → ratio (0-1) for storage"
  (`deadtime: deadtimeUs / 1000000`, serial-reader.js:1044) and stores the per-minute average rounded
  to 3 decimals as `dt` (serial-reader.js:1166). The session uploader does the same
  (`dtSum += deadtimeUs/1000000`, average, session-manager.js:577, 592). The chart plots this number
  directly under a "%" label. The `upload-manager.js` `.txt` path instead stores
  `dt: Math.round(m.dtSum)` — the rounded **sum** of raw column 7 (upload-manager.js:100, 132), a
  different quantity. [outside scope; cited only to explain what the chart shows.]
- Also observed: the per-event column 7 in CosmicWatch output is described as "Deadtime in
  microseconds" (serial-reader.js:1031); dividing μs by 1e6 gives seconds, which the comment calls a
  "ratio (0-1)".
- Info (cfg:120-123): "Percentage of time the detector is unable to register new events (processing
  previous events). High dead time (>10%) may indicate excessive event rates or hardware issues."

### 2.7 Source "terminal" — in-chart Terminal (cm:254-274, 287-305)

- Destroys the slot's chart, hides the canvas, creates `<div class="chart-terminal" id="chartTerminalN">`
  with initial line "Terminal ready — connect a detector to start." (class `term-system`)
  (cm:258-271).
- Hides chart-type, RT-type and download buttons for that slot (cm:274); colour and info remain
  (info popup shows nothing because `CHART_INFO.terminal` does not exist, cm:992-993; colour popup
  shows nothing because the slot has no chart, ae:175-176).
- Lines are appended by `appendTerminalLine(html)` to the **first** slot whose source is `terminal`
  (`indexOf`, cm:288-295); auto-scrolls to bottom; keeps at most 500 lines (cm:302-304).
- Line classes from serial-reader [serial-reader.js:1318-1322]: `[System]`/`[SYSTEM` → `term-system`
  (warning colour), `[Error]` → `term-error` (danger), `[OK]`/`[Success]` → `term-good` (success),
  else `term-data` (default terminal blue `#5090e0`). Each line prefixed `[<local time>]` and `<`
  escaped. Terminal styling: background `#060a14`, monospace, 0.85 rem (css:632-645).
- Switching a terminal slot back to a chart source re-creates the chart and re-shows the canvas,
  type and download buttons (cm:275-284). The terminal div is kept hidden (history preserved).

### 2.8 Colour palette constants (cfg:41-66)

Minute data: events `#40c4aa`, muons `#f0c040`, sipmAvg `#5090e0`, sipmMax `#e07050`, sipmMin
`#9070e0`, temp `#e07050`, pressure `#9070e0`, deadtime `#d4a020`.
Realtime overlay ("DIFFERENT hues from base (clearly distinguishable)", cfg:55): rtEvents `#80f0c0`,
rtMuons `#f09040`, rtSipm `#70b8f0`, rtTemp `#f09040`, rtPressure `#c090f0`, rtDeadtime `#f0d060`.
Fallback for unknown RT dataset: `rgba(128,128,128,0.3)` (cm:608).

---

## 3. Time ranges, view modes, real-time

### 3.1 Range selection (cm:53-80; ae:277-287, 434-446; ui:57-61, 121-151)

- Clicking a time button: if `custom` → open the Custom Range modal and return (active button
  unchanged); otherwise set `active` on the clicked button, call `setTimeRange(all|int)`, and show/hide
  the global RT button (ae:278-287). The mobile select does the same and syncs the desktop button
  highlight (ae:435-446).
- `setTimeRange(range)` (cm:53-73):
  - For 1 or 5: if `!DataManager.hasRealtimeData()` → error toast "1m/5m views require real-time data.
    Enable it when connecting a detector." and **return** (range not changed); if
    `isRealtimeExpired()` → error toast "Real-time data is stale (>5 min old). Reconnect the detector to
    use 1m/5m views." and return. (Note: app-entry has already moved the `active` highlight to the
    clicked button before this check, ae:282-284, so the highlight can show 1m/5m while the chart stays
    on the previous range.)
  - Saves `munra_range` in localStorage, removes RT overlay datasets when leaving 5m, restarts the
    axis timer, schedules an update.
- Persisted range is restored on load (ae:42-45; cm:310-311): `'all'`, `'custom'` or an integer,
  default 15. On restore of 1/5 without realtime data the same toast appears and the range stays at
  the value loaded by `_loadPreferences` (cm:311).
- `custom` is persisted as the string `'custom'` but the start/end values are **not** persisted
  (cm:74-80); after reload with `'custom'` and no start/end, the render falls through to the default
  branch with `rangeMs = 15 min` (cm:365, 370).
- 1m/5m button availability (ae:58-80): class `rt-disabled` (opacity 0.35, `pointer-events:none`,
  css:199-203) when no realtime data or expired; tooltip "Real-time data is stale. Reconnect
  detector." or "Enable real-time data when connecting a detector". Re-evaluated on every data change,
  every realtime change and every 30 s (ae:48-56, 451). When realtime expires while on 1m/5m: info
  toast "Real-time data expired. Switching to 15m view." and the range switches to 15 (ae:70-78).
  "Expired" = last realtime entry older than `PERF.REALTIME_RETENTION_MS` = 8 min
  [data-manager.js:59-64; cfg:35]. The mobile select is not disabled for 1m/5m (only `.time-btn`
  elements are toggled).

### 3.2 Window per range — ACCURATE mode (cm:358-386)

| Range | Data used | X min / max |
|---|---|---|
| 1 (1m) | **realtime only**, separate renderer (3.5) | now−60 s / now |
| 5 (5m) | minute records **plus** realtime overlay (3.4) | now−5 min / now |
| 15 … 43200 | minute records with `timestamp*1000` within [now−range−2 min, now+2 min] | now−range / now |
| `all` | all minute records, unfiltered | first / last record (or now−15 min…now if empty) |
| `custom` | minute records within [start−2 min, end+2 min] | start / end (from modal) |

- Edge buffer `PERF.CHART_EDGE_BUFFER_MS = 2 min` (cfg:38). Comment (cm:378-379): "Include buffer
  points beyond visible range so lines extend to chart edges. Chart.js clips rendering at axis
  min/max, so extra points create edge continuity."
- The window slides with wall-clock time: axis timer every `PERF.TIME_AXIS_INTERVAL_MS = 10 s`
  (2 s for 1m/5m) schedules an update — always for 1m/5m, otherwise only in ACCURATE mode and when
  data exists (cm:757-769; cfg:33).
- Update throttle: `PERF.CHART_THROTTLE_MS = 1000` ms, 300 ms for 1m/5m, rendered in
  `requestAnimationFrame` (cm:329-341; cfg:32). Comment: "Use faster throttle for realtime views
  (1m/5m) so charts respond instantly".
- Empty state: if there are no minute records and not STACKED and not 1m/5m, `_updateCharts` returns
  immediately (cm:356) — charts are left as they were (empty on first load; no message is drawn).
- Gap handling (ACCURATE only): between consecutive records more than `GAP_THRESHOLD_MS = 2 min`
  apart, a marker `{timestamp: t+1, isGap: true}` is inserted whose y is `null`; with
  `spanGaps: false` the line breaks (cm:414-425; cfg:127). README: "Accurate — X-axis shows real
  timestamps; gaps between sessions are visible." (RM:205)
- Downsampling: if more than `PERF.MAX_CHART_POINTS = 500` points (after gap insertion), LTTB to 500
  points (cm:427-428; cfg:31). The LTTB implementation selects points using **`ec` only** as the Y
  value for every source [data-manager.js:209-245]. README: "Charts are capped at 500 points using the
  LTTB (Largest-Triangle-Three-Buckets) downsampling algorithm to prevent browser lag with large
  datasets." (RM:214)
- No other aggregation: each plotted point is one stored minute record (or the LTTB-selected
  subset). There is no re-binning into hours/days for long ranges.

### 3.3 STACKED mode (cm:371-375, 388-412, 692-705; ae:289-294)

- Toggle `#modeSwitch`; persisted as `munra_stacked` (`'true'`/`'false'`) (cm:81-85). Labels
  "ACCURATE"/"STACKED" highlighted via `updateModeLabels` (ui:50-54).
- Selection for numeric ranges: the **last N minute records**, N = range in minutes
  (`allData.slice(-wanted)`), regardless of their dates (cm:372-373). So "1h" stacked = last 60 stored
  minutes, wherever they are in time. For `all` and `custom` the same filters as ACCURATE apply, then
  the stacking transform.
- Transform: each record gets x = index × 1000, real time kept in `realTime` and in
  `_stackedRealTimes` (cm:395-407). X axis switched to `linear`, min 0, max (n−1)×1000; tick labels
  are the real time of the nearest index formatted `toLocaleTimeString([], {hour:'2-digit',
  minute:'2-digit'})` (cm:694-705) — time only, no date. Tooltip shows full real date/time (cm:131).
- No gap markers in STACKED (cm:415). The axis timer does not refresh STACKED views for non-RT ranges
  (cm:765).
- README: "Stacked — Sessions are concatenated into a continuous curve; X-axis adapts to available
  data." (RM:206)
- Observed: in the 1m view STACKED has no effect (1m renderer does not use stacking). In the 5m
  STACKED view the RT overlay is built against the stacked index range (`cMin=0`, `cMax=(n-1)*1000`,
  cm:408-409, 454), so realtime points with real-ms x values fall outside it.

### 3.4 5m view — minute data + realtime overlay (cm:451-480, 488-609)

- Base datasets: the normal minute datasets (2.3-2.6) over now−5 min…now.
- Overlay: realtime records (`DataManager.getRealtimeData()`, fields `ts` ms, `sipm`, `temp`,
  `pressure`, `deadtime`, `coincident` [serial-reader.js:1210-1217]) filtered to the window ± 2 min
  (cm:490-496), appended as extra datasets after the minute datasets (cm:474-480, 555-589):

| Source | RT datasets (label → value) | Transform | Axis |
|---|---|---|---|
| events | `RT Events` → count of realtime records per 1-second bucket; `RT Muons` → count with truthy `coincident` per second | `floor(ts/1000)*1000` buckets; y = **events per second** | `y` (same axis as Events/min) |
| sipm | `RT SiPM` → `sipm` per event | missing → 0 | `y` |
| temp | `RT °C` → `temp`; `RT hPa` → `pressure/100` | Pa → hPa | `y` and `y1` |
| deadtime | `RT Dead Time` → `deadtime` per event | none | `y` |

  (cm:500-552, 591-599). Comment: "Event Rate: aggregate by second (count events & muons per second)".
  Observed: per-second counts are drawn on the same Y axis as per-minute counts.
- RT datasets have `order: 10` ("render behind minute data"), colours from the RT palette
  (cm:570-579, 601-609).
- RT chart type per slot (`_realtimeChartTypes`, default `bar` for every slot, cm:33), persisted
  `munra_slotN_rtChartType` (cm:318-319, 794). The per-slot and global "RT" buttons appear only in
  5m (cm:455-457, 913-918; ae:162-165).
- Leaving 5m removes overlay datasets (cm:65-69, 729-742).

### 3.5 1m view — realtime only (cm:349-353, 611-685)

- Uses only realtime records, window now−60 s…now (+2 min buffer before filtering).
- If none in the window: every dataset is emptied and the axes still move (cm:622-628) — empty chart,
  no message.
- Per source (overlay datasets stripped first, cm:638-643):
  - events: per-second buckets — `Events/min` dataset shows events **per second**, `Muons/min` shows
    coincidences per second (labels unchanged) (cm:647-651).
  - sipm: the instantaneous `sipm` value is written to all three datasets (Avg/Max/Min identical);
    comment "in RT there's no min/max separation" (cm:653-662).
  - temp: `temp`, `pressure/100` (cm:664-671).
  - deadtime: `deadtime` per event, no transform (cm:673-679).
- X unit `second` (window ≤ 5 min).
- Realtime availability: realtime nodes are subscribed with `child_added` limited to the last
  `PERF.REALTIME_LIMIT = 5000` entries [data-manager.js:144-152; cfg:36]; comment there: "OLD:
  .on('value') re-downloaded ALL 500 entries on every new event → at 11 events/sec that's ~550 entries
  * 50 bytes * 11/sec = 300KB/sec! NEW: .on('child_added') only downloads each new entry once."

### 3.6 Custom range modal (idx:491-510; ui:121-147)

- Title "Custom Time Range"; inputs "Start Date & Time" / "End Date & Time" (`datetime-local`);
  "Apply Range".
- Pre-fill: first and last minute record of the loaded profile; if none, now−1 h … now (ui:125-133).
  Pre-fill uses `toISOString().slice(0,16)` (UTC) while `datetime-local` values are parsed back as
  local time (`new Date(s)`, ui:140) — observed: in a non-UTC zone the pre-filled window is shifted by
  the UTC offset.
- Validation toasts: "Select both dates" (error), "Start must be before end" (error). Success: toast
  "Custom range applied", highlight CUSTOM, close modal (ui:136-147).

---

## 4. Chart styling controls

### 4.1 Chart types (cfg:76-85; cm:772-883)

Cycle order: `line` "Line + Dots" → `line-only` "Line Only" → `smooth` "Smooth + Dots" →
`smooth-no-dots` "Smooth Curve" → `bar` "Bar Chart" → `scatter` "Scatter" → back.

| Type | Chart.js type | Points | Tension | Border | Other |
|---|---|---|---|---|---|
| line (default) | line | radius = dotSize, hover +2, hit +4 | 0 | 1.5 | |
| line-only | line | none | 0 | 2 | |
| smooth | line | dotSize | `tension` setting | 2 | |
| smooth-no-dots | line | none | `tension` setting | 2 | |
| bar | bar | none | 0 | 1 | `barThickness 4` px ("explicit pixel width for time-axis bars"), `maxBarThickness 40`, `minBarLength 2`, fill at 0.7 alpha |
| scatter | scatter | dotSize | 0 | 1.5 | `showLine false` |

- Type is **per slot** (comment "Chart type PER SLOT (not per source)", cm:29-30), persisted
  `munra_slotN_chartType` (cm:780). Changing type destroys and re-creates the chart
  ("Clean recreation — no recursion", cm:803-808).
- `_styleDatasetForType` comment: "RESET ALL point properties explicitly to avoid stale values"
  (cm:827).
- Global type button: uses slot 0's type as reference and applies the next type to all non-terminal
  slots (cm:921-935).

### 4.2 Per-slot colour popup (ae:168-206)

- Popup (class `chart-info-popup`, max-width 300 px) titled "Colors"; one `<input type=color>` per
  dataset labelled with the dataset label; "🎲 Randomize All" button. Clicking the colour button again
  closes it (toggle shares the class with the info popup, so it also closes an open info popup).
- `input` event → `setDatasetColor(slot, ds, colour)`: sets border/point colours, background at 0.7
  (bar) or 0.5 alpha, saves `localStorage munhub_color_<slot>_<ds>`, redraws (cm:1015-1034).
- Randomize: N distinct colours by golden-angle hue spacing (137.508°), S 65-85 %, L 50-65 %
  (cm:1037-1063).
- **Observed: saved colours are never read back** (no `getItem('munhub_color_…')` anywhere in the
  branch); colours reset to defaults on reload and on any chart re-creation (type change, source
  change, style slider).

### 4.3 Global "Colors & Style" modal (idx:581-592; ae:209-275)

- Built dynamically. "Style Settings": "Dot Size" range 1-8 step 0.5 (default 3); "Smooth Tension"
  range 0-1 step 0.05 (default 0.4) with live value labels (ae:217-228; cfg:69-73).
  Each slider `input` → `setCustomization(key, value)` → `localStorage munhub_chart_<key>`, all
  charts re-created (cm:892-900). These values ARE read back (cm:886-889).
- `CHART_DEFAULTS.barWidth = 0.85` exists and is returned by `getCustomizations()` but no control uses
  it and bar width is fixed at 4 px (cfg:71; cm:849, 1081).
- "Dataset Colors": every dataset of every chart slot, label + "(slot N)" (1-based), colour picker;
  "🎲 Randomize All" re-randomises all four slots and rebuilds the modal (ae:230-268).
- Close: ×, backdrop click, Esc (ae:272-275, 424).

### 4.4 Chart info popup (cm:983-1004)

- Clicking "i" toggles a popup inside the panel with `CHART_INFO[source].title` and `.desc`
  (texts in 2.3-2.6), close "×", **auto-closes after 8 s**. Positioned absolute top 40 px, max-width
  340 px, fade-in (css:813-836).

### 4.5 Per-slot CSV download (cm:953-980)

- Exports **what is currently in the chart's datasets** (i.e. the visible window, after gap insertion
  and LTTB downsampling, and including RT overlay datasets in 5m).
- Header `Timestamp,DateTime,<dataset labels>` (commas in labels replaced by `;`).
- Rows: union of all x values sorted; `Timestamp` = x in ms (in STACKED: the index × 1000, not a real
  time), `DateTime` = `new Date(x).toISOString()` (UTC); each column = y or empty.
- Values are the plotted values (pressure already in hPa, dead time unscaled, gap rows null).
- Points with x = 0 are skipped (`if (p?.x)`), which drops the first STACKED point.
- File name `munhub_<source>_<YYYY-MM-DD>.csv`; toast "Downloaded <source> data".

---

## 5. Modals and settings

General modal behaviour: `.modal` hidden, `.modal.active` = flex overlay (css:650-655); sizes
`modal-sm` 440 px, `modal-lg` 740 px, `modal-xl` 900 px (css:662-664). Each closes with its × and with
a click on the backdrop (About ae:109, Settings ae:306, Custom ae:419, Detector ae:378, Colors ae:275;
Auth/Admin in auth.js).

### 5.1 Keyboard

- **Esc** closes the topmost open overlay, checked in this order: globalColorModal, adminModal,
  aboutModal, authModal, settingsModal, customRangeModal, detectorSetupModal; then the profile panel;
  then the user dropdown (ae:421-432). Only one per key press. Modals created dynamically by other
  modules (user settings, CMD link, profile modals) are not in the list.
- No other keyboard shortcuts. Auth forms submit on Enter (native `<form>`).

### 5.2 Settings modal (idx:426-489; ui:64-118; ae:299-327)

Title "Settings"; two-column grid ≥ 640 px (css:681-682).
- **General**
  - "Language / Idioma" select: Español (`es`), English (`en`); value from `munra_language`, default
    `es` (ae:311). Change → save, call `setLanguage` (auth.js), toast "Idioma cambiado a Español" /
    "Language changed to English" (ae:312-316).
    Observed: `index.html` contains no `data-i18n` attributes, so the static dashboard text stays
    English; `setLanguage` only affects strings produced through `t()` in auth.js (toasts, auth
    modals). Translation tables exist for `en` and `es` [auth.js:20, 111].
  - "Timezone" select: Ecuador (GMT-5) `America/Guayaquil`, Colombia (GMT-5) `America/Bogota`,
    Peru (GMT-5) `America/Lima`, UTC (idx:443-451). **No handler or storage anywhere in the branch** —
    it has no effect; charts use browser local time.
- **Database Connection** (`#databaseSettingGroup`): help "Connect to a custom Firebase Realtime
  Database, or use the default MunHub server."; "Source" select Default (MunHub) / Custom URL; custom
  URL input (placeholder `https://your-project-default-rtdb.firebaseio.com/`) shown only for Custom;
  "Apply & Connect" (idx:454-469; ae:320-327).
  - Apply: URL empty → result "Enter a URL" (error); else "Connecting…", saves `munra_firebase_url`,
    `FirebaseManager.init(url)` → "Connected!" (success) and reload profiles, or "Failed: <message>"
    (ui:103-118). On open the select reflects the saved URL (ui:89-99).
- **Data Management** (`#dataManagementGroup`): "Upload Session" (file types
  `.json,.jsonl,.csv,.txt,.log`) → `UploadManager.handleSessionFile`; "Upload Profile" (`.zip,.json`) →
  `UploadManager.handleProfileFile`; "Export CSV" → `UploadManager.exportAll()` (idx:471-480;
  ae:409-413).
- **CMD / Terminal Link** (`#cmdLinkGroup`): "Connect your Python CMD application to your web
  account." + "Link CMD Session" → `showCmdLinkModal()` if defined (idx:482-486) [auth.js:1397].
- Visibility: Database, Data Management and CMD Link sections shown only when logged in or admin;
  hidden for guests (ui:73-87). General is always visible.

### 5.3 About modal (idx:292-363)

Logo, "MunHub", "Cosmic Ray Data Platform", "v5.0 · Feb 2026"; description of the platform and
CosmicWatch detectors; section "The MuNRa Network" (MuNRa = Muon Network for Research and Academia;
EL-BONGO Physics project; EU Erasmus+ CBHE; Latin America and Europe); section "Team" (three named
credits with roles); section "Institution" (USFQ, Ecuador; LeopardLab research group); links GitHub
(`https://github.com/alexanderkholodov1/MunHub`, new tab) and Contact (mailto LeopardLab address)
(idx:300-359).

### 5.4 Connect Detector modal (idx:365-424; ae:337-406)

- Opened by the "Detector" top-bar button (only visible when logged in).
- Compatibility box (`#serialCompatWarning`): shown only when `navigator.serial` is absent; title
  "WebSocket Bridge Mode"; text: bridge works with all browsers; Step 1 `pip3 install pyserial
  websockets`; Step 2 `python3 tools/serial_bridge.py`; Step 3 Click Connect; link "Download
  serial_bridge.py" (`tools/serial_bridge.py`, download) (ae:358-371).
- Collapsible `<details>` "First time? Check prerequisites": Chrome, Edge or Opera (Web Serial API);
  USB data cable (not charge-only); USB driver; Windows driver links CH340 (wch-ic.com), CP2102
  (Silicon Labs), FTDI; "After installing a driver: unplug & replug USB, check Device Manager shows a
  COM port, then try again." (idx:379-398).
- Step 1 "Select Profile": `#setupProfileSelect` filled with every profile the user can write
  (`canEditProfile`), pre-selecting the profile selected in the hidden select (ae:343-356).
- Step 2 "Options": checkbox "Enable real-time data" "(uses more bandwidth)" — unchecked by default
  (idx:405-411).
- Step 3 "Start Recording" — "Choose where to run the data terminal:"
  - "Open in New Tab": requires a profile (toast "Select a profile first"), opens
    `terminal.html?profile=<id>&realtime=1|0` in a new tab (ae:381-388).
  - "Open in Chart Slot": requires a profile; picks the highest-numbered slot that is not already a
    terminal (3→0; falls back to 3), sets its source to Terminal, and calls
    `connectSerialPort(profileId)` (toast "Serial port API not available" if missing) (ae:391-406).
    Observed: `connectSerialPort()` declares no parameters [serial-reader.js:272], and the realtime
    checkbox is not passed on this path; profile and realtime are applied later by
    `startRecording(profileId, enableRealtime)` [serial-reader.js:509] (outside this scope).

### 5.5 Auth modal (idx:512-545) [behaviour in auth.js, outside scope]

Three forms switched in place: Login (Email, Password, "Login", links "Forgot password?",
"Create account"); Register (Display Name, Email, Password min 6, Confirm min 6, "Register",
"Already have an account?"); Forgot (Email, "Send Reset Link", "Back to login"); error box
`#authError`.

### 5.6 Admin modal (idx:547-579) [behaviour in auth.js/db-admin.js, outside scope]

Tabs Users / Profiles / Database. Users table: Email, Name, Role, Actions. Profiles table: Profile,
Owner, Visibility, Actions. Database panel initially "Loading database info...". Only reachable from
the "Admin Panel" dropdown item shown for role `admin`.

### 5.7 Toasts (ui:13-20; css:878-884)

Bottom-right stack, auto-removed after **3 s**, types `success` (green left border), `error` (red),
`info` (blue; default), slide-in animation, max-width 360 px. Exposed as `window.showToast`
(ae:9).

---

## 6. Themes

- Two themes: dark (default, `:root`) and light (`[data-theme="light"]`) (css:8-34).
  - Dark: bg `#0c1220` / `#141d2e` / `#1c2740`, border `#283350`, text `#e0e6f0` / `#7a8599`, accent
    gold `#f0c040`, secondary teal `#40c4aa`, success `#40c4aa`, warning `#d4a020`, danger `#e05050`,
    info `#5090e0`. Header comment: "Cosmic / Lunar themed scientific dashboard — fully responsive. Deep
    space backgrounds, moonlight silver text, star gold accents" (css:1-5).
  - Light: bg `#f0f2f6` / `#ffffff` / `#e4e8f0`, border `#c8d0dc`, text `#1a2030` / `#6a7488`, accent
    `#c89820`, secondary `#30a088`.
- Toggle sets `body[data-theme]` to `light` or `''`, persisted as `munra_theme` (`light`/`dark`), swaps
  sun/moon icons (ui:30-47). No OS `prefers-color-scheme` detection.
- Chart canvases keep the dark-palette tick/grid colours in both themes (cfg:64-65); the in-chart
  terminal keeps its dark background (css:634).
- Font: system stack `-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Inter', sans-serif`;
  stat values and terminal monospace (`JetBrains Mono`, `Cascadia Code`) (css:41, 486, 635).

---

## 7. Responsive behaviour (css)

| Width | Behaviour | Where |
|---|---|---|
| ≥ 769 px | Full-viewport app, no page scroll, 2×2 grid fills the height | css:49, 360, 467, 522 |
| ≤ 1250 px | Brand sub-title hidden | css:126 |
| 769-1024 px (tablet) | Smaller paddings, time buttons 0.75 rem, smaller stats and headers, 2 px grid gaps | css:524-526, tablet block |
| ≤ 768 px | Top bar wraps (left, right, then centre row full width); action texts hidden; time buttons replaced by a dropdown; page scrolls; stats bar wraps; one chart per row, 290 px tall | css:50, 323-339, 504-508, 528-548 |
| ≤ 480 px | Status text hidden; ACCURATE/STACKED switch hidden; smaller logo and buttons | css:342-349 |
| ≥ 640 px | Settings modal two columns | css:682 |
| Profile panel | 320 px, max 85vw at any width | css:372-386 |

README: "Responsive design — Works on desktop, tablet, and mobile screens." (RM:45); browser table:
"Mobile browsers | View only | Full support" (RM:254).

---

## 8. Persistence (localStorage keys used by the in-scope files)

| Key | Content | Read | Written |
|---|---|---|---|
| `munra_range` | `1`…`43200`, `all`, `custom` | cm:310, ae:20 | cm:67, 78 |
| `munra_stacked` | `'true'`/`'false'` | cm:309, ae:19 | cm:83 |
| `munra_slot{0-3}_source` | source key | cm:314, ae:86 | cm:243 |
| `munra_slot{0-3}_chartType` | chart type | cm:316 | cm:780, 806, 928 |
| `munra_slot{0-3}_rtChartType` | RT chart type | cm:318 | cm:794, 943 |
| `munhub_chart_dotSize`, `munhub_chart_tension` | numbers | cm:887 | cm:893 |
| `munhub_color_{slot}_{ds}` | hex colour | **never read** | cm:1032 |
| `munra_theme` | `light`/`dark` | ui:33 | ui:39 |
| `munra_language` | `es`/`en` | ae:311, auth.js:204 | ae:313, auth.js:212 |
| `munra_firebase_url` | DB URL | ui:90 | ui:110 |

- On load, slot sources differing from the defaults are re-applied (ae:83-97). If localStorage throws,
  defaults are used (ae:16-23, 84-90). Note `ChartManager._loadPreferences` itself reads localStorage
  without a try/catch (cm:308-321).
- CLAUDE.md: "localStorage for prefs: Theme, time range, chart slot sources are persisted per-browser
  only. No cross-device sync." (CL:82)

---

## 9. Data refresh pipeline as seen by the user

- `DataManager.onChange` (minute data rebuilt from `sessions/*/minutes`, debounced) → chart update and
  1m/5m button refresh (ae:48-51). `onRealtimeChange` → update only when on 1m/5m (ae:52-56).
- Minute data shown = all sessions of the selected profile flattened, `{timestamp: <minute key in
  seconds>, session, ...fields}`, sorted by time [data-manager.js:182-193]. Duplicate minute keys from
  different sessions are both kept (each is a separate point).
- Live minute appearance: a minute is written by the recorder at the end of the minute; the chart
  updates when the session child changes.
- Stats bar is driven by the chart window (last record), while the status pill is driven by the
  profile's `latest` node.

---

## 10. README — documented features and statements (verbatim where useful)

- Branch banner (RM:12-22): live at `https://munhub-lab.web.app` ("the old `munra-1.web.app` and
  `munhub-1.web.app` now redirect here"); "stable v5 platform (vanilla JS + Firebase) that colleagues
  use today to connect the detector and record data, while the ground-up v6 reconstruction happens on
  `main`"; backend Firebase project `munhub-1`, "Accounts and the full historical dataset were migrated
  here, cleaned of temporary realtime data"; "Apply v5 fixes here (this branch), then deploy to
  `munhub-lab`. Do not deploy production from `main`"; "Versioning lives in the commit message (e.g.
  `v5.4.2-rc: …`)".
- One-line flow (RM:24-26): "a detector streams data over USB → the browser/agent reads it → per-minute
  averages (and optional short-lived realtime) are stored in Firebase → the dashboards render it live."
- Features list (RM:36-46): browser serial reader (Web Serial on Chrome/Edge, or Python WebSocket
  bridge for any browser); real-time charts — "Four configurable chart slots (Events, SiPM signal,
  Temperature & Pressure, Dead Time) with six chart types, Accurate/Stacked view modes, and 14
  time-range presets including custom date ranges"; per-minute aggregation "averaged every minute and
  stored indefinitely. Real-time per-event data is optionally stored for up to 5 minutes";
  multi-profile system (public/private, shared, by ownership); session management (start/stop, upload
  raw logs, CSV download, duplicate detection with merge resolution); auth with admin/user/guest roles;
  admin panel (DB size, storage quota, DB duplication/migration, root URL switching); i18n "Full
  English and Spanish translations; switchable from the UI"; dark/light themes "Toggle with persistent
  preference"; responsive; CI/CD "GitHub Actions workflow deploys to Firebase Hosting on every push to
  main".
- Quick start (RM:85-119): view public profiles without an account at `https://munra-1.web.app`
  (old URL, RM:89); Web Serial steps (sign in → serial terminal icon → select profile, Connect → choose
  port → Start Recording); bridge: `pip install pyserial websockets`, `python public/tools/serial_bridge.py`,
  "auto-detects the detector, opens the serial port at 9600 baud, and starts a WebSocket server on
  ws://localhost:8765", "The serial reader will automatically detect and use the bridge".
- Deploy own instance (RM:121-141): set `FIREBASE_CONFIG`, `firebase deploy`, first admin by setting
  `/users/<uid>/role = "admin"` in the console.
- Minute record table (RM:151-164): `ts` Unix timestamp **ms**; `dt` ISO 8601 datetime; `ec`
  events/min; `cc` muons/min; `sm`/`sx`/`sn` SiPM avg/max/min mV; `tp` °C; `pr` Pa; `d` dead time
  average %. "All values are averages (not sums) computed from every event received within that
  minute." — Observed against the code: minute key is in **seconds** (cm:431, `timestamp*1000`);
  dead time is stored in field **`dt`** as a 0-1 ratio (serial-reader.js:1166), there is no `d` field
  read by the charts; `ec`/`cc` are counts, not averages.
- Real-time records (RM:166-168): "Records older than 5 minutes are automatically deleted. These power
  the 1m and 5m chart views." — code uses 8 minutes (`REALTIME_RETENTION_MS`, cfg:35).
- DB layout (RM:172-180): `/users/{uid}`, `/profiles/{id}/`, `.../sessions/{sid}`,
  `.../sessions/{sid}/minutes/{ts}`, `.../realtime/{ts}`, `.../latest`, `/organizations/{orgId}`.
- Security rules summary (RM:184-189).
- Chart system (RM:195-214): time-range table (1m, 5m = real-time events, "Only available when
  real-time data exists"; 15m-30d = minute records "Always available"; Custom = minute records, date
  range picker); view modes; chart types "Each chart slot stores its type preference in localStorage";
  LTTB 500 points.
- Serial formats (RM:220-227): CosmicWatch tab-separated
  `125 1704067200 245 102 48.5 101325 24.5 0.14 0 1`, JSON `{"ev": 125, "cc": 23, "sipm_avg": 48.5, ...}`,
  Key-Value `TRG 1 CH 1 ADC 245 TEMP 22.5 PRES 101320`, CSV.
- Tech stack (RM:233-243): no build tools, plain script tags.
- Browser compatibility (RM:249-254): Chrome/Edge/Opera native; Firefox, Safari via bridge; mobile
  view only.
- Conventions (RM:281-284): "Data is never filtered or discarded — scientific integrity is
  non-negotiable." Contributing (RM:307): "Pull requests that touch data processing must verify that
  aggregation uses averages (not sums) and that no data is silently discarded."
- Version history (RM:290-296): 1.0 Python desktop + SQLite; 2.0 web + Firebase; 3.0-3.2 roles,
  sessions, admin; 4.0-4.8 Web Serial, security, modular JS, i18n, LTTB, sharing, Accurate/Stacked,
  custom ranges; 5.0 rewrite as MunHub — bandwidth-optimised subscriptions, WebSocket bridge,
  standalone terminal, session upload with duplicate detection, DB migration tools, organisations,
  six chart types with colour customisation.
- External resources (RM:319-322): MuNRa detector documentation (RedCLARA GitLab), Firebase, Web
  Serial, Chart.js.

## 11. CLAUDE.md (v5 branch) — documented constraints

- No build step, bundler or test suite; static files from `public/` (CL:24).
- Module order and responsibilities (CL:30-46); chart-manager "1000ms throttle"; data-manager "LTTB
  downsampling (max 500 chart points), realtime cleanup".
- CL:58: "`data-manager.js` uses `child_added/changed/removed` listeners (not `value`) to avoid
  re-downloading entire sessions on each minute save — a v5.0 change. Reverting to `once('value')`
  patterns will cause bandwidth regressions."
- Schema (CL:62-71): realtime "per-event records (8-minute sliding window)"; minute fields list `d`
  (dead time %) — same naming discrepancy as README; "All values are averages, never sums — scientific
  data integrity requirement, not a preference."
- Non-obvious constraints (CL:80-85):
  - "Realtime auto-expiry: If realtime data is >8 min old, the 1m/5m time-range buttons disable and the
    view silently falls back to 15m. This is intentional — no user notification." — Observed: the code
    does show an info toast "Real-time data expired. Switching to 15m view." (ae:73), and the
    `setTimeRange` toast says ">5 min old" (cm:61).
  - Serial support (Web Serial vs bridge on `ws://localhost:8765`).
  - localStorage prefs per-browser only.
  - Admin panel only for `role === 'admin'` from the database.
  - "Cache-busting: JS/CSS files use `?v=5.0`" — actual value `?v=5.4.4` (idx:20).
  - "CSS variables: Light/dark theme is handled entirely via CSS variable swapping in `ui-manager.js` —
    no class toggling on `<body>`." — Observed: it is done by a `data-theme` attribute on `<body>`
    (ui:44) selecting the `[data-theme="light"]` variable block.

---

## 12. Known limitations and observed quirks (factual list, in-scope code)

1. Dead-time chart labelled "%" / "Dead Time %" plots the stored `dt` unscaled; live-recorded `dt` is a
   0-1 value (μs/1e6) (cm:224-225, 448; serial-reader.js:1044, 1166); `.txt` uploads store a rounded
   sum (upload-manager.js:132).
2. In 1m view, Event Rate shows events **per second** under the "Events/min"/"Muons/min" labels;
   in 5m the per-second RT overlay shares the per-minute Y axis (cm:500-540, 647-651).
3. In 1m view SiPM Avg/Max/Min are the same instantaneous value (cm:658).
4. Zero values of `tp`, `dt`, `pr` render as gaps; missing `ec/cc/sm/sx/sn` render as 0 (cm:432-434).
5. LTTB keeps points chosen by `ec` only for all sources (data-manager.js:219-232).
6. STACKED numeric range = last N stored minutes, not a time window (cm:372-373); STACKED tick labels
   show HH:mm only.
7. Custom range start/end not persisted (cm:74-80); pre-fill uses UTC ISO strings (ui:127-132).
8. Timezone setting has no effect (no handler).
9. Language setting does not translate the dashboard (no `data-i18n` in index.html); default `es`.
10. Per-dataset colours are saved but never restored (cm:1032).
11. `barWidth` customisation exists in config but unused (cfg:71).
12. Charts keep dark-theme axis colours in light theme.
13. No chart empty-state message; when no minute data, charts are not updated (cm:356).
14. Stats bar not updated in 1m view and reflects the chart window's last record, not `latest`.
15. Clicking a disabled-check 1m/5m (via mobile select or before the 30 s refresh) moves the
    highlight but `setTimeRange` refuses and the charts stay on the old range (ae:282-284; cm:55-63).
16. Per-slot CSV export contains the plotted (windowed, downsampled, transformed) points, not raw
    stored records; STACKED exports index-based timestamps (cm:953-980).
17. Version strings disagree: About "v5.0 · Feb 2026", `APP_VERSION` 5.4.2-rc / "Jul 2026", assets
    `?v=5.4.4`.
18. README/CLAUDE.md disagree with code on realtime retention (5 vs 8 min), minute timestamp unit
    (ms vs s), dead-time field name (`d` vs `dt`), expiry notification and theme mechanism (see 10-11).

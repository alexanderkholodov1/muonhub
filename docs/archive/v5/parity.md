# v5 ↔ v6 parity matrix

**The maintainer's rule (2026-12-06): v6 is based on v5.** v6 has everything v5 has, plus the new;
every difference is written, justified and decided by him.

- **v5 reference:** `origin/v5-production` at `b9462f1` (v5.4.5, 2026-07-13, the last commit; it
  auto-deploys to `munhub-lab.web.app`). The inventory in [`inventory/`](inventory/README.md) was
  written from that commit; the rows marked ✔ were re-checked in the v5 code on 2026-12-18.
- **v6 reference:** branch `v6.0.0-alpha.0.4.3/toward-v6.0.0-beta.1`, 2026-12-18.
- **Older documents in this branch that describe v5 (`V5-LEGACY-REFERENCE.md`, first-attempt specs
  0001–0077, `docs/archive/`) are superseded by this matrix and the inventory.** Where they disagree,
  this file and the v5 code win.

Status: **same** · **missing** (v5 has it, v6 not yet) · **built 2026-12-18** · **different**
(intended, with the reason) · **v5 defect** (not copied) · **v6 only**. **Decision** marks a row he
decides.

## 1. Acquisition

| v5 behaviour | v6 | Status |
|---|---|---|
| Recording from the browser: Web Serial in Chrome/Edge (inventory acquisition §1) | The agent (`apps/agent`, spec 0087) reads the port; the browser does not record | **different** — ADR-007: the browser tab must stay open and loses data on sleep or crash; the agent keeps raw lines on disk. **Decision:** the agent installer exists only for Ubuntu x64; v5 works from any Chrome on Windows or macOS. Proposal: keep the agent, add a Windows build of it in the lab beta. |
| Python WebSocket bridge, raw log file kept even with no client (§2) | Agent raw mirror (daily log + Unix socket) and a v5-compatible WebSocket bridge (`apps/agent/src/bridge`) | **same** (superset) |
| MuNRa line `Event TimeStamp ADC1 ADC2 SiPM Pressure Temp DeadTime Coincident COSMIC` (§3.5) ✔ | Device type `MUNRA` v2 (`packages/shared/src/v2/device-types/builtin.ts`) | **same** |
| Dead time: per-event µs ÷ 1e6, mean per minute, labelled "Dead Time (%)" (`serial-reader.js:1044`, `config.js:103`) ✔ | Per-event µs; live time per minute = 60 s − Σ d_i (`aggregator.ts`) | **different** — v5 stores the mean blind time per event and corrects nothing, and the "%" label is false. v6 measures live time (≈ 9 % on the lab detector) so the rate can be corrected. **Decision** (recommended: v6's). |
| Glued records `…COSMIC488 …` split (Web Serial only) (§3.4) | Framing splits concatenated `COSMIC` records in every path | **same** (v5 bug fixed) |
| Header and lines starting with a letter rejected, not counted (§7.1–2) | Parser `headerPattern` → `header`, not an event | **same** |
| Non-numeric or missing columns become 0 and enter the averages (§7.5) | Absent quantities stay absent | **v5 defect** (ADR-006: absent is never 0) |
| Host clock gives timestamps and minute buckets; device time and event id discarded (§7.8) | Host time for minutes; device time and event id kept (gaps counted, clock checks) | **v6 only** (more information, same minute bucketing) |
| First event of a new minute attributed to the previous minute (§7.9) | Each event in its own minute | **v5 defect** |
| First and last partial minutes discarded (§7.11) ✔ | Same (`aggregator.ts`, ADR-006) | **same** |
| A minute with 0 events is never written (§7.12) | Written as n = 0 only when the device was alive on both sides (silence window); a gap is never 0 | **different** — a true zero is data; a silence is a gap. |
| Minute fields `ec cc sm sn sx tp pr dt`, averages, rounded ✔ | `n`, amplitude mean/min/max, temperature, pressure (hPa), live/dead time, quality | **same** content; pressure in hPa (v5 Pa); `cc` see next row |
| `cc` "Muons/min" = events with coincident flag (§3.7) | Coincidence flag parsed; not called muons | **different** — scientific honesty (single SiPM: charged-particle rate). |
| Writes fire-and-forget, no retry, no local persistence (§7.13) | SQLite outbox, ordered retries, read-back | **v6 only** |
| Realtime per-event data, optional, pruned to 8 min (`config.js:35`) ✔ | Live window (`pushLiveEvents`, `pruneLive`, `subscribeLive`) | **same** in the data layer; the web dashboard does not show it yet → **missing** (§3 below) |
| `latest` node, once per second | Stream status (`setStatus`, public projection) | **same** |
| No auto-reconnect (§7.17) | Reconnect with backoff, silence watchdog | **v6 only** |
| Session created at start; a crashed tab leaves `recording` forever (data §0.4) | Sessions end on reset, loss, clock step; crash recovery closes them | **v6 only** |
| Standalone terminal page with the raw lines (`terminal.html`) | Agent local panel on `127.0.0.1` and raw mirror; no web terminal | **different** — raw lines stay on the agent machine (bandwidth quota). |
| File import: raw log, JSON session, profile JSON, duplicate detection (§5, data §4.5–4.6) | `muonhub-agent import <file>` (spec 0103) | **built, raw logs.** Through the agent's own parser, classifier and aggregator, into a history stream (D14). Differences from v5, each on purpose: times are never invented (no 24 h rescaling, no "today" or file-name anchor: a zone-less file needs `--utc-offset`, a bare log needs its header or `--start`); the v5 bridge's time prefix is stripped (v5 shifted the columns by two); partial first and last minutes are discarded; existing data is never overwritten (v5's "keep uploaded" is not offered). JSON session and profile files are per-minute v5 data: the migration tool converts them (F, spec 0101). |

## 2. Data, accounts and sharing

| v5 behaviour | v6 | Status |
|---|---|---|
| Profiles (one per detector), public/private, shared with users (data §5) | Stations, devices, streams; visibility public/institution/private; members viewer/editor | **different** — ADR-004 vocabulary; same capability, finer. |
| Every profile, private ones included, readable without signing in (data §0.5) | Deny by default; anonymous reads only public projections | **v5 defect** |
| A user can make themselves admin (data §0.6) | No self-granted rights (ADR-009) | **v5 defect** |
| Anonymous visitors see the full charts of public profiles | Anonymous see the landing, the network map, public status and public day summaries; per-minute data of a public station needs an account | **missing.** **Decision** (recommended: public minutes for public stations, read in bounded ranges to protect the 10 GB/month download quota). |
| Transfer of a profile's owner by an admin | Owner transfers ownership with a notice | **different** (ADR-009) |
| Rename profile id, delete profile, delete session (data §5.7–5.8, §4.8) | Rename station and device; no delete of stations or sessions | **different** — raw data is immutable (ADR-006). Deleting a whole station is **missing** (**decision**: allow the owner to delete a station with typed confirmation?). |
| Register with display name, sign in, reset password (data §7.4) | Same, plus email verification and Google sign-in | **same** (+) |
| Edit display name and language in User Settings | Language switch in the header; editing the display name after sign-up is **built 2026-12-18** (`/app/account`) | **same** |
| Admin panel: users and roles, all profiles, DB size estimate (data §7.5–7.7) | — | **missing.** **Decision:** proposed for the open-platform beta (quota monitor, ADR-005) without "change root database" or "duplicate database". |
| Change root database URL, duplicate database (data §7.7) | — | **v5 defect** (affects only one browser; requires open write rules). |
| CMD linking with an unsigned base64 token (data §7.8) | Agent signs in with its own account and refresh token | **v5 defect** (and denied by v5's own rules). |
| Per-session download as CSV/JSON, chart CSV, export all (data §6) | CSV of the minutes shown on the stream dashboard, **built 2026-12-18** | **same** for the range shown; per-session and whole-account export **missing** (open-platform beta). |
| Downsampling LTTB to 500 points | uPlot draws every minute | **different** (no reduction needed at minute resolution up to 30 days). |

## 3. Interface

| v5 behaviour | v6 | Status |
|---|---|---|
| Chart: event rate per minute | Rate per minute with the mean ± √N | **same** (+) |
| Chart: SiPM signal (avg, min, max) | Amplitude chart (mean per minute; min and max in the CSV) **built 2026-12-18** | **same** |
| Chart: temperature & pressure | Two charts | **same** |
| Chart: dead time ("%", really the mean seconds per event) | Live-time fraction per minute (% of the minute the detector was live), **built 2026-12-18** | **different** (honest quantity; see §1) |
| 14 time ranges: 1m, 5m (realtime), 15m … 30d, all, custom (`config.js:88`) | 1 h, 6 h, 24 h, 72 h, 7 d, 30 d **built 2026-12-18**; custom range **built 2026-12-18** | **same**, except 1m/5m realtime views: **missing** (needs the live window on the dashboard; lab beta, when the agent writes live events) |
| Four configurable chart slots, six chart types, colours, Accurate/Stacked | Fixed layout | **missing** — design work, after his approval of the functionality |
| Dark/light themes, keyboard shortcuts | Dark theme only | **missing** — design work |
| English and Spanish | English source, Spanish translation, switch in the header | **same** |
| In-chart terminal | — | see "standalone terminal", §1 |
| About modal, help panel for drivers | About, science, join and data pages (spec 0093) | **same** (+) |

## 4. What is v6 only

Multichannel and sampled data model, calibrations and assemblies (data model ready), the network map,
the landing with the live detector, public profiles of member names, the simulator (virtual
detector), corrected physics, security rules with negative tests, end-to-end and accessibility
suites.

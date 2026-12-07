# MuonHub v5 inventory: acquisition and processing pipeline

Source: branch `origin/v5-production`, read with `git show` (nothing was checked out or run).
Files covered (line counts verified):

| File | Lines | Role |
|---|---|---|
| `public/js/serial-reader.js` | 1657 | Web Serial / WebSocket-bridge client, line parsing, per-minute aggregation, Firebase writes, realtime cleanup |
| `public/tools/serial_bridge.py` | 474 | Python serial-to-WebSocket bridge with a local raw log file |
| `public/terminal.html` | 515 | Standalone "Data Terminal" page that hosts serial-reader.js with shims |
| `public/js/upload-manager.js` | 352 | Session file import (raw log / JSON), profile JSON import, CSV export |
| `public/js/config.js` | 127 | Constants (Firebase config, PERF limits, field labels, gap threshold) |

All references are `file:line` on that branch. Quotes from code comments are exact. This document describes
behaviour only. Where the code does something that its own comments do not say, it is labelled
"Observation (from code reading)" and described, not judged.

---

## 1. Connection layer

### 1.1 Mode selection (serial-reader.js)
- Two modes, held in `_connectionMode` = `'serial' | 'websocket' | null` (serial-reader.js:63).
- `connectSerialPort()` (272-362): if `'serial' in navigator` is false, it goes straight to `connectWebSocketBridge()` (274-276).
  If Web Serial exists, it **always** uses Web Serial. The browser never tries the bridge automatically when Web Serial
  exists. The bridge is only suggested in the error text (333-335).
- `isSerialSupported()` = `'serial' in navigator` (107-109).
- `detectOS()` (74-83): order CrOS → `chromeos`, then Linux, Mac, Win (platform or UA), else `unknown`. Comment: "Order matters: ChromeOS ua contains 'Linux' too, check first".
- `detectBrowser()` (89-102): Edg/ → Edge, OPR/ → Opera, Chrome/, Firefox/, Safari/ (in that order); `serialCapable = 'serial' in navigator`.
- `getSerialCompatInfo()` (115-144): returns `{supported, message, help, bridgeAvailable: true, bridgeMessage}` with OS-specific Chrome install hints.

### 1.2 Web Serial parameters
- `navigator.serial.requestPort()` with **no filters** (282).
- `serialPort.open({ baudRate: 9600, dataBits: 8, stopBits: 1, parity: 'none', flowControl: 'none' })` (343-349).
- On open success: `_connectionMode='serial'`, `isSerialConnected=true`; console "Serial port connected at 9600 baud (Web Serial API)" (357-359).
- On open failure: `serialPort = null`, throws a diagnostic built by `_buildSerialErrorDiagnostic` (350-355). Comment: "Port selected but open() failed — this is the common Linux permissions issue".

### 1.3 Error diagnostics (`_buildSerialErrorDiagnostic`, 150-263)
Classification by lowercase substring of `error.message`, first match wins:
1. `permission` / `access denied` / `failed to open serial port` → "SERIAL PORT PERMISSION ERROR" with OS fixes (Linux: `sudo usermod -a -G dialout $USER`, `sudo chmod 666 /dev/ttyACM0`, `groups $USER`, ttyUSB0 note; macOS: Security & Privacy; Windows: Device Manager, CH340/FTDI driver), plus "Is another program using the port?" (155-194).
2. `busy` / `in use` / `locked` / `resource` → "SERIAL PORT IS BUSY" (Linux: `fuser`, `lsof`, `fuser -k`) (196-213).
3. `not found` / `no such` / `device` / `disconnected` → "SERIAL DEVICE NOT FOUND" (215-235).
4. `cancel` / `no port selected` / `error.name === 'NotFoundError'` → "No serial port was selected. Click \"Connect\" again to choose a port." (237-241).
5. `network` / `security` / `sandbox` → "SECURITY RESTRICTION … requires a secure context (HTTPS or localhost)" (243-249).
6. Otherwise "SERIAL CONNECTION ERROR: <msg>" with generic Linux fixes (251-262).

Port-picker cancel / empty picker (283-337): when `pickError.name === 'NotFoundError'` or the message contains `cancel`, it throws a long "NO SERIAL PORT SELECTED" message. On Windows it includes driver download links: CH340 `https://www.wch-ic.com/downloads/CH341SER_EXE.html`, CP2102 `https://www.silabs.com/developers/usb-to-uart-bridge-vcp-drivers`, FTDI `https://ftdichip.com/drivers/vcp-drivers/`, and "try CH340 first". macOS: `brew install --cask wch-ch34x-usb-serial-driver`. Linux: ls/dmesg/chmod/dialout. All OSes end with the bridge alternative (`pip3 install pyserial websockets`, `python3 tools/serial_bridge.py`).

`handleSerialConnect` (1452-1477) prints each diagnostic line as its own `[Error] …` terminal line, and the toast shows only the first line.

### 1.4 WebSocket bridge client (serial-reader.js 369-455)
- URL constant `WS_BRIDGE_URL = 'ws://localhost:8765'` (64), fixed and not configurable.
- If a bridge socket is already OPEN, it throws "WebSocket bridge is already connected." (370-372).
- A **3 s timeout** (406) rejects with a "WEBSOCKET BRIDGE NOT RUNNING" quick-start message (python3 on linux/macos, `python tools\serial_bridge.py` otherwise, and the download URL `${window.location.origin}/tools/serial_bridge.py`) (377-406).
- `onopen`: clears the timeout, sets `_wsConnected=true`, `_connectionMode='websocket'`, `isSerialConnected=true`, and resolves (416-423).
- `onerror`: **clears the timeout** and logs to the console only. Comment: "The error event fires but has no useful info — the timeout handles the message" (425-429).
  - Observation (from code reading): because `onerror` clears the timeout, a refused connection (error, then close) neither resolves nor rejects the promise. `onclose` does nothing either, because `_connectionMode` is not yet `'websocket'` (431-440). The "BRIDGE NOT RUNNING" text is only shown when the socket hangs without an error event.
- `onclose` after a connection: if mode is websocket and connected, sets `isSerialConnected=false`, prints "[System] WebSocket bridge disconnected.", and shows the toast "Bridge disconnected" (431-440).
- **No automatic reconnection** in either mode. `disconnectWebSocketBridge()` closes the socket and nulls the state (447-455).

### 1.5 Disconnect (461-502)
- If recording, it calls `await stopRecording()` first. The comment says "saves partial minute data", but stopRecording actually **discards** the partial minute (see 3.6).
- Web Serial: `serialReader.cancel()`, `releaseLock()`, `serialPort.close()`, each in its own try/catch.
- In all cases it resets `_connectionMode=null`, `isSerialConnected=false`, `isRecording=false`. On error it also nulls the reader, port and ws, then rethrows.

---

## 2. Python bridge (`public/tools/serial_bridge.py`)

### 2.1 Configuration (86-106)
`WS_HOST="localhost"`, `WS_PORT=8765`, `BAUD_RATE=9600`, 8 data bits, 1 stop bit, parity none. `BRIDGE_VERSION='1.1'`.
State dict: `clients` (set), `serial`, `running`, `data_file`, `data_file_path`, `save_locally=True`.
Dependencies: `pyserial`, `websockets`. It tries `websockets.asyncio.server.serve` and falls back to `websockets.serve` for older versions (62-84). A missing dependency prints the install instructions and exits 1.

### 2.2 CLI (335-344)
- The positional argument is the port path (`/dev/ttyACM0`, `COM3`).
- `--no-save` disables the local file. `--help` prints the docstring. Note: `-h` is checked inside `flags`, which only holds `--` args, so `-h` is treated as a port argument.

### 2.3 Port auto-detection (`detect_serial_ports`, 109-141; selection 355-397)
Each port gets a score: `arduino` in description or manufacturer +10; `acm` in device +5; `usb` in description +3; `ch340`/`ftdi`/`cp210` in description +4; `bluetooth` or `bt` in description −10. Ports are sorted by descending score.
- No ports: prints troubleshooting and exits 1.
- One port: auto-selected.
- Several ports: interactive prompt `Select port [1-N] (default: 1)`. Empty input picks 1. `ValueError`/`EOFError` picks the first port.

### 2.4 Serial open (160-201)
`serial.Serial(port, baudrate=9600, bytesize=EIGHTBITS, stopbits=STOPBITS_ONE, parity=PARITY_NONE, timeout=1, xonxoff=False, rtscts=False, dsrdtr=False)`. Errors print OS-specific fixes (permission → dialout/chmod; Windows → "Run this script as Administrator"; busy → fuser), then the bridge exits 1.

### 2.5 Local raw log file (403-421, 238-250, 458-465)
- Name `munra_data_YYYYMMDD_HHMMSS.csv` (local time), created in the **current working directory**.
- Header lines:
  ```
  # MuNRa Detector Data — <isoformat>
  # Serial port: <port> at 9600 baud
  # Format: timestamp<TAB>raw_line
  # (This file replaces minicom — all data is saved here)
  ```
- Every non-empty stripped line is written as `"%Y-%m-%d %H:%M:%S.mmm\t<line>\n"` (local host clock, milliseconds by truncating `%f`), then `flush()` per line.
- Lines are saved **whether or not a browser is connected**.
- On shutdown it appends `# Session ended: <isoformat>`.
- Progress: first line logged, then every 500 lines.

### 2.6 Read loop (`serial_reader`, 210-289)
- Polls `sp.in_waiting`. If there are bytes, it reads them all, decodes UTF-8 with `errors="replace"`, appends to a buffer, splits on `"\n"`, keeps the last fragment, and `strip()`s each line (which also removes `\r`). With no data it sleeps 10 ms.
- **No glued-line (COSMIC+digit) splitting in the bridge**, and none in the browser's WebSocket loop either (see 3.2).
- Broadcast: only if `clients` is non-empty. The message is JSON `{"type":"serial_data","line":<line>,"ts":int(time.time()*1000)}`. Lines that arrive while no browser is connected are **not buffered** for later delivery; only the file keeps them. Clients that raise `ConnectionClosed` are removed.
- `serial.SerialException`: prints "Detector may have been disconnected. Waiting...", sleeps 2 s, and retries with the **same handle**. There is no reopen or re-enumeration logic. Any other exception sleeps 0.5 s.

### 2.7 WebSocket handler (292-332)
- On connect it sends `{"type":"bridge_info","version":"1.1","serial_port":<port>,"baud_rate":9600,"os":<platform.system()>,"message":"MuNRa Serial Bridge connected"}`.
- Accepts commands: `{"type":"ping"}` → `{"type":"pong","ts":ms}`; `{"type":"status"}` → `{"type":"status","serial_connected":bool,"clients":n,"serial_port":port}`. Non-JSON input is ignored.
- Several browsers can connect at the same time; all of them get every line.
- Binds to `localhost` only. `address already in use` gets a hint (`lsof -ti :8765 | xargs kill`) (450-457).
- SIGINT/SIGTERM set `running=False`. In `finally` it closes the file and the serial port.

### 2.8 Browser handling of bridge messages (serial-reader.js 737-807)
- The `onmessage` handler is installed **only when recording starts** (`readWebSocketLoop`, called from `startRecording`). Messages are ignored while `!isRecording` (750).
  - Observation (from code reading): `bridge_info` is sent right after the socket opens, before recording normally starts, so the "[OK] Bridge: …" line (755-758) is usually never shown.
- `serial_data` with a non-empty `line` goes through `msg.line.trim()` and `processDataLine` (760-781).
- **The bridge `ts` field is ignored.** Timestamps come from the browser clock (see 3.3).
- If the message is not JSON, the raw `event.data.trim()` is processed as a data line (782-793).
- Socket close while recording prints "[Error] WebSocket bridge disconnected while recording!" and "[Info] Data collected so far is safe. Restart the bridge and reconnect to continue.", then chains the original onclose (797-806). `isRecording` is **not** reset, the partial minute is not discarded here, and the session status stays `recording`.
- Progress every 100 lines: "Bridge progress: …".

### 2.9 Web Serial vs bridge differences (summary)

| Aspect | Web Serial | Bridge |
|---|---|---|
| Browsers | Chrome/Edge/Opera (`navigator.serial`) | any |
| Baud | 9600 8N1, no flow control | 9600 8N1, timeout 1 s, no flow control |
| Line split | `\n` in browser plus **COSMIC+digit glued-line split** | `\n` in Python; **no glued-line split** |
| Decoding | `TextDecoder` (UTF-8, streaming) | `utf-8, errors="replace"` |
| Local raw file | none | `munra_data_*.csv` with host timestamp per line |
| Timestamp used | browser `Date.now()` at parse | browser `Date.now()` at parse (bridge `ts` ignored) |
| Device loss | loop ends; `NetworkError` / "The device has been lost." not printed to the terminal | bridge retries every 2 s on the same handle; browser sees nothing |
| Reconnect | none | none in browser; the bridge keeps serving new WS clients |

---

## 3. Recording, parsing and aggregation (serial-reader.js)

### 3.1 Start recording (`startRecording`, 509-586)
Preconditions: connected; port present (serial) or ws OPEN (websocket); `profileId` non-empty. Otherwise it throws ("Not connected. Click \"Connect\" first.", "Serial port not connected", "WebSocket bridge not connected. Run the bridge script and reconnect.", "No profile selected").
- `sessionId = 'session_' + Date.now()` (ms) (529).
- Prints user email (or "NOT LOGGED IN"), profile, session, and path `profiles/${profileId}/sessions/${sessionId}/` to the terminal.
- **Firebase write:** `profiles/{profileId}/sessions/{sessionId}` `.set({ startTime: Date.now() /*ms*/, name: 'Session ' + new Date().toLocaleString(), status: 'recording' })` (540-544). This write is awaited. On failure it resets the state. PERMISSION_DENIED gets a specific message ("This is NOT a serial port error — it is a Firebase database error.", logged in or not, "Check that you own this profile or have edit permissions.") (545-564).
- Then: `resetMinuteData()`, `currentMinute = Math.floor(Date.now()/60000)`, `_firstMinuteIsPartial = true`, `_latestWriteErrors = 0`, `_lastLatestUpdate = 0` (571-575).
- Terminal messages: "Data will be saved every minute.", the current minute boundary, and "First save will happen at the next minute boundary." (566-568).
- Starts `readWebSocketLoop` or `readSerialLoop` (not awaited) and returns the sessionId.

### 3.2 Web Serial read loop (`readSerialLoop`, 635-729)
- Uses `serialPort.readable.getReader()` and `new TextDecoder()` instead of pipeTo. Comment: "pipeTo locks the readable stream permanently — getReader can be released" (641-644).
- Appends `decoder.decode(value, {stream:true})` to a buffer, splits on `'\n'`, and keeps the last fragment (665-669).
- **Glued-line repair** (671-681), quoted:
  ```
  // Detector sometimes omits \n between records:
  //   "...0 COSMIC488 1059953..." → two events glued together
  // Split any such concatenated lines on the COSMIC+digit boundary
  const subLines = rawLine.split(/(?<=COSMIC)(?=\d)/);
  ```
  It only splits where `COSMIC` is immediately followed by a digit. Other glue patterns are not repaired.
- Each line is `trim()`med (this removes `\r`). Empty lines are skipped. Then `processDataLine(trimmed, enableRealtime)`. Counters `linesProcessed/linesParsed/linesFailed`. Exceptions are counted as failed, and only the first 3 are printed ("Line processing crashed").
- Progress every 100 processed lines: "Progress: N lines received, P parsed OK, F skipped".
- The loop runs `while (isRecording)` and exits on `done` or an exception. Errors named `NetworkError` or with message `'The device has been lost.'` are **not** printed to the terminal; others are (710-713).
- `finally`: **discards the partial minute** ("Discarding partial minute (N events) on loop exit — only complete minutes are saved."), prints a summary with the exit reason, and releases the reader lock (714-728).
- After an unplug the loop ends, but `isRecording` stays true and the session node keeps `status: 'recording'` until the user presses Stop.

### 3.3 Timestamps
- The **host (browser) clock** is used for everything stored. `parseTabSeparatedLine` sets `timestamp: Date.now()` (1036), with the comment "Use current time for database".
- The detector's own timestamp column (`detectorTimestamp`, ms since detector boot) and `eventId` are parsed (1024-1025) but **never stored or used** for aggregation, ordering or gap detection.
- Minute bucketing uses `Math.floor(Date.now()/60000)` **at processing time**, not the event timestamp (890).
- The bridge `ts` is ignored (2.8).
- Exceptions: the CSV format uses column 6 as the timestamp if present (1077), and the JSON format uses whatever the object carries (see 3.4).

### 3.4 `processDataLine` (821-934): filters and format dispatch
1. **Every line is echoed** to the terminal first, raw (823).
2. **Header / non-data rejection** (825-831). A line is rejected (returns false, counted as "skipped") if it matches **any** of: it starts with a letter `/^[A-Za-z]/`; it contains `[`; it contains `Event`; it contains `TimeStamp`. Comment:
   ```
   // The detector sends a header like:
   //   "Event TimeStamp[ms] ADC1 ADC2 SiPM[mV] Pressure[Pa] Temp[C] DeadTime[us] Coe..."
   // Also skip lines that are clearly NOT data (contain brackets, labels, etc.)
   ```
3. Rejected if `line.length < 5` or the line has no digit (833-836).
4. Dispatch, first match wins (840-867):
   - starts with `{` → `JSON.parse(line)`; invalid JSON returns false with a console warning.
   - `/^\d+[\t ]+\d+[\t ]+\d+/` → `parseTabSeparatedLine` (PRIMARY).
   - contains `COSMIC` → `parseTabSeparatedLine`.
   - contains `TRG` and `/TRG\s+\d/` → `parseKeyValueLine`.
   - contains `,` and starts with a digit → `parseCSVLine`.
   - `/^\d+\s+\d+/` → `parseSpaceSeparatedLine`.
   - otherwise not parsed (returns false).
   - Observation (from code reading): the key-value format `"TRG 1 CH 1 …"` starts with a letter, so step 2 rejects it and `parseKeyValueLine` is unreachable. A JSON line that contains `[` or the word `Event` is also rejected by step 2.
5. If `parsedData` is null, returns false.
6. Comment (873-874): "ALL DATA IS PROCESSED — no filtering, no validation … Scientific data is NEVER discarded regardless of values." There is no range or sanity check on any value.
7. First successful parse (per page load; the static flag `processDataLine._firstParsed` is never reset) prints "[OK] ✓ First data parsed! sipm=…mV temp=…°C pres=…Pa".
8. `aggregateData(parsedData)` (883). Then the minute-boundary check (889-904, see 3.6). Then the local realtime push and the optional Firebase realtime write (906-925). Then `updateLatestData` (927-931). Each step has its own try/catch, so one failing step does not stop the others. Returns true.

### 3.5 Line formats and column interpretation

#### Format A (PRIMARY): detector whitespace-separated (`parseTabSeparatedLine`, 994-1048)
Header from the detector: `Event TimeStamp[ms] ADC1 ADC2 SiPM[mV] Pressure[Pa] Temp[C] DeadTime[us] Coincident COSMIC`
Examples in code: `"270 111753 60 1881 0.9 76501.6 27.1 46100 0 COSMIC"` (31, 1000) and `"9\t332741\t50\t225\t0.3\t76363.0\t28.1\t44572\t0\tCOSMIC"` (815).
Split: `line.split(/[\t ]+/)`, then trim, then drop empty tokens. **At least 7 tokens are required**; with fewer it returns null and logs a console warning.

| Idx | Meaning (code comment) | Parse | Stored as |
|---|---|---|---|
| 0 | Event ID/counter | `parseInt \|\| 0` | `eventId` (not persisted) |
| 1 | Timestamp ms (detector internal) | `parseInt \|\| 0` | `detectorTimestamp` (not persisted) |
| 2 | ADC1 raw | `parseInt \|\| 0` | `adc1` (not persisted) |
| 3 | ADC2 raw | `parseInt \|\| 0` | `adc2` (not persisted) |
| 4 | SiPM mV | `parseFloat \|\| 0` | `sipm` |
| 5 | Pressure Pa | `parseFloat \|\| 0` | `pressure` |
| 6 | Temperature °C | `parseFloat \|\| 0` | `temp` |
| 7 | Dead time µs | `parseInt \|\| 0` | `deadtime = deadtimeUs / 1000000` |
| 8 | Coincident flag 0/1 | `parseInt \|\| 0` | `coincident` |
| 9 | "COSMIC" marker | ignored | — |

Plus `timestamp: Date.now()` and `trg: 1` ("Assume triggered if we received data").
- **Deadtime conversion:** µs ÷ 1e6, so the value is in seconds. The code comment reads "Convert μs → ratio (0-1) for storage" (1044). Example: 46100 gives 0.0461. `parseInt` drops any fractional µs.
- **Non-numeric or missing columns become 0, never null.** `parseFloat('abc') || 0` gives 0. With 7 or 8 tokens, deadtime and/or coincident become 0. So for format A, temp and pressure are never null and a 0 enters the averages.
- Extra columns beyond index 9 are ignored.

#### Format A' (fallback): `parseSpaceSeparatedLine` (1054-1063)
Used when a line matches `^\d+\s+\d+` but not the primary regex (for example, the third token does not start with a digit). It splits on `\s+`, drops empty tokens and literal `COSMIC` tokens, requires 7 or more tokens, rejoins them with tabs, and calls `parseTabSeparatedLine`. The column mapping is the same.

#### Format B: JSON object (841-848)
`JSON.parse(line)` is used as `parsedData` **as is**: no mapping, no unit conversion, no defaults. Fields read later: `sipm`, `temp`, `pressure`, `deadtime`, `coincident`, `timestamp`.
- Observation (from code reading): if the object has no `timestamp`, then `latest.ts` becomes `NaN`, and with realtime on, the realtime key becomes `realtime/undefined`. `coincident` must be the number `1` to count. A missing `sipm` makes `sipmSum` NaN for that minute.

#### Format C: key-value (`parseKeyValueLine`, 940-992), unreachable (see 3.4)
Example `"TRG 1 CH 1 ADC 245 TEMP 22.5 PRES 101320 DT 0.15"`. Reads token pairs (keys case-insensitive): TRG→trg; ADC→`sipm = value*0.5` ("typical conversion: ADC * 0.5"); SIPM/MV→sipm; TEMP/T→temp; PRES/P→pressure; DT/DEADTIME→deadtime (no conversion); COIN/COINCIDENT→coincident; TIME/TS→timestamp. Defaults: `timestamp: Date.now()`, sipm 0, temp/pressure/deadtime null, coincident 0.

#### Format D: CSV (`parseCSVLine`, 1069-1085)
Docstring: `"trg,sipm,temp,pressure,deadtime,coincident,timestamp"`. It splits on `,` and trims; **5 or more fields** are required.
- `timestamp = parts[6] ? parseInt(parts[6]) : Date.now()` (the unit is not specified; used as given).
- `trg = parseInt(parts[0]) || 1` (so 0 becomes 1).
- `sipm = parseFloat || 0`.
- `temp` / `pressure` / `deadtime` = parseFloat if the field is non-empty, else **null** (the deadtime is not divided by 1e6).
- `coincident = parseInt || 0`.
- Only reached if the line does not match the primary regex and has no `COSMIC`.

### 3.6 Per-minute aggregation

Accumulator `minuteData` (46-58, reset at 1125-1139): `eventCount, coincidentCount, sipmSum, sipmMin=Infinity, sipmMax=-Infinity, tempSum, tempCount, pressureSum, pressureCount, deadtimeSum, deadtimeCount`.

`aggregateData` (1091-1120):
- `eventCount++` for **every parsed line**. One line counts as one event.
- `coincidentCount++` only if `data.coincident === 1` (strict number 1).
- `sipm` is always added to the sum and to min/max, with no null check.
- `temp`, `pressure` and `deadtime` are added and counted only if not null/undefined. For format A they are never null.

**Minute-boundary logic** (889-904), as written:
```js
const nowMinute = Math.floor(Date.now() / 60000);
if (currentMinute !== null && nowMinute !== currentMinute) {
    if (_firstMinuteIsPartial) { /* discard */ _firstMinuteIsPartial = false; }
    else { saveMinuteData(); }
    resetMinuteData();
    currentMinute = nowMinute;
}
```
- The check runs **after** `aggregateData` for the incoming line. So the **first event processed in a new minute is counted in the previous minute's record** (it is aggregated, then the old bucket is saved together with it, then the bucket is reset).
- A boundary is only detected **when a line arrives**. There is no timer. If no line arrives for a while, the open bucket is closed by the next line, whatever minute it arrives in. The record keeps the old `currentMinute` key. Minutes without any line get no record, so they appear as gaps.
- **First minute discarded:** `_firstMinuteIsPartial = true` at start. The first boundary crossing discards the bucket with "[System] Discarding first partial minute (N events in incomplete minute) — only complete minutes are saved." (892-895).
- **Last minute discarded:** `stopRecording` (600-606) and the read-loop `finally` (715-719) both discard. Comment:
  ```
  // DISCARD partial minute data — only complete minutes are scientifically valid.
  // A partial minute would show artificially low event counts (e.g., 30 events
  // in 20 seconds looks like 30/min instead of ~90/min), misleading researchers.
  ```
- `saveMinuteData()` is **called without await** (fire-and-forget), and the bucket is reset right away.

**Stored minute record** (`saveMinuteData`, 1145-1197):
- It returns without writing if no profile or session is active (with an error line), or if `eventCount === 0`.
- Key: `timestamp = currentMinute * 60`, which is **Unix seconds of the minute start**.
- Path: `profiles/{recordingProfile}/sessions/{recordingSession}/minutes/{unixSeconds}`, written with `.set(avgData)`, which overwrites.
- Fields (exact):

| Field | Meaning | Computation | Null when |
|---|---|---|---|
| `ec` | event count | `eventCount` (integer) | never |
| `cc` | coincident ("muons") count | `coincidentCount` | never |
| `sm` | SiPM mean, mV | `round(sipmSum/eventCount *10)/10` (1 decimal) | never |
| `sn` | SiPM min, mV | `round(min*10)/10`; 0 if Infinity | never |
| `sx` | SiPM max, mV | `round(max*10)/10`; 0 if -Infinity | never |
| `tp` | temperature mean, °C | `round(tempSum/tempCount*10)/10` | `tempCount === 0` |
| `pr` | pressure mean, Pa | `Math.round(pressureSum/pressureCount)` (integer) | `pressureCount === 0` |
| `dt` | dead time mean, seconds per event (µs/1e6 averaged over events) | `round(deadtimeSum/deadtimeCount *1000)/1000` (3 decimals) | `deadtimeCount === 0` |

- There is **no `ts` field** inside live-recorded minute records; the timestamp is only the key. Upload-imported records do have `ts` and `ts_iso` (see 5.2).
- There is no rate computation (events/s), no deadtime correction of counts, and no derived pressure or temperature correction in this pipeline. "Rate" is simply `ec` per minute.
- `config.js:95-104` `FIELD_LABELS`: ec 'Events/min', cc 'Muons/min', sm 'SiPM Avg (mV)', sn 'SiPM Min (mV)', sx 'SiPM Max (mV)', tp 'Temperature (°C)', pr 'Pressure (Pa)', dt 'Dead Time (%)'. The label says %, while the stored value is the mean per-event µs/1e6.
- Success line: "[OK] ✓ Minute saved → HH:MM:SS | ec events, SiPM avg sm mV, Temp tp°C, Pressure pr Pa". On error, PERMISSION_DENIED gets a 5-6 line explanation; others get "[Error] Failed to save minute data: …". There is **no retry**: a failed minute is lost apart from whatever the Firebase SDK queues itself (RTDB compat SDK, in-memory queue only; no disk persistence is enabled in these files).

### 3.7 Coincidence / muon handling
- Column 8 of format A is the coincident flag. Only the value `1` counts. `cc` = number of events in the minute with flag 1. The comment calls it "Coincident count (muons)" (1160).
- No coincidence logic is computed in software. The flag comes from the detector as is.

### 3.8 Live "latest" node (`updateLatestData`, 1236-1280)
- Throttle: at most once per 1000 ms of host time (1243-1246). `_lastLatestUpdate` is reset to 0 at start.
- Write: `profiles/{profileId}/latest` `.set({ ts: Math.floor(data.timestamp/1000) /*seconds*/, sipm, temp, pressure, deadtime /*seconds*/, ec: minuteData.eventCount })`. Comment: "Uses seconds for backward compatibility with existing app.js code".
  - Observation (from code reading): `ec` is the count in the **current open minute bucket** at that moment, not a full-minute count. It is read after `aggregateData` and after a possible reset at a boundary.
- Error throttling: the first error is printed (with a PERMISSION_DENIED-specific message), then every 10th ("Firebase write failed (Nx)"). On the next success after errors it prints "[OK] Firebase writes resumed after N errors." Comment: "Log first error and then every 10th error (avoid spam but don't hide issues)".

### 3.9 Realtime per-event data
- **Local in-memory:** if a profile is recording and `DataManager.pushLocalRealtime` exists, every parsed event is pushed as `{ts: data.timestamp (ms), sipm, temp, pressure, deadtime, coincident}`. This happens regardless of the realtime flag. Comment: "works regardless of enableRealtime — no Firebase writes, no bandwidth" (907-918). In terminal.html it is a no-op shim.
- **Firebase realtime** (only when `enableRealtime` is true), in `saveRealtimeData` (1202-1230): `profiles/{profileId}/realtime/{timestamp_ms}` `.set({ts: ms, sipm, temp, pressure, deadtime, coincident})`. One write per event, not awaited by the caller.
  - Observation (from code reading): the key is the ms timestamp, so two events processed in the same millisecond (likely when one serial chunk holds several lines) overwrite each other in `realtime`. Minute aggregates are not affected.
- The UI flag comes from the `#enableRealtimeCheck` checkbox (main app, 1505) or from the query param `realtime=1` (terminal.html:347).
- **Prune-on-write** (1218-1226), quoted: "Prune-on-write: bound the realtime node as new points arrive, throttled to once per cleanup interval. Tying the prune to the incoming data flow (not only a background timer, which browsers throttle) is what keeps realtime from growing without limit and overrunning the free-tier database." It runs `cleanupRealtimeData` when `now - _lastRealtimePrune >= PERF.CLEANUP_INTERVAL_MS` (5 min).
- `cleanupRealtimeData(profileId)` (1286-1305): `cutoff = now - PERF.REALTIME_RETENTION_MS` (8 min). Query `realtime.orderByChild('ts').endAt(cutoff)`, then one multi-path `update` setting every matching key to null. Errors go to the console only.
- **Timer-based cleanup** (main app only, called from `handleStartRecording`/`handleStopRecording`; terminal.html does **not** call it):
  - `startRealtimeCleanup` (1567-1588): it cancels a pending stop-timeout. If already scheduled it returns. Otherwise it waits `PERF.REALTIME_RETENTION_MS` (8 min; the code comment says "5 minutes"), runs one pass, then repeats every `CLEANUP_INTERVAL_MS` (5 min), skipping a pass if a write-triggered prune ran within the interval ("one prune per interval regardless of which path fires").
  - `stopRealtimeCleanup` (1596-1620): if the start-timeout is still pending (recording shorter than 8 min), it cancels it and runs one immediate pass. Otherwise it runs a final pass after 60 s and clears the interval. Comment: "Using 1 min (not 8 min) so stale data is removed even if the browser closes shortly after the user stops recording."
  - `_runCleanupNow` (1623-1634) uses `recordingProfile || _lastCleanupProfile` and updates `_lastRealtimePrune` (shared throttle).
- `handleStartRecording` has the comment "Start realtime data cleanup (always, since realtime data is always saved now)" (1525). It is called even when realtime is off.

### 3.10 Stop recording (`stopRecording`, 591-627)
1. `isRecording = false`, then `serialReader.cancel()` to unblock the read loop.
2. Discard the partial minute (3.6).
3. `profiles/{p}/sessions/{s}` `.update({ endTime: Date.now() /*ms*/, status: 'completed' })`. Errors are printed and not thrown.
4. Null `recordingProfile`, `recordingSession`, `_latestWriteErrors`.
- If the page closes or the device is lost without Stop, the session keeps `status: 'recording'` and has no `endTime`. There is no `onbeforeunload` handling in these files.

### 3.11 Session node schema (live recording)
```
profiles/{profileId}/sessions/session_{ms}/
    startTime: <ms>           name: "Session <toLocaleString()>"     status: "recording" | "completed"
    endTime:   <ms>           (on stop)
    minutes/{unixSeconds}: { ec, cc, sm, sn, sx, tp, pr, dt }
profiles/{profileId}/latest:   { ts (s), sipm, temp, pressure, deadtime, ec }
profiles/{profileId}/realtime/{ms}: { ts (ms), sipm, temp, pressure, deadtime, coincident }   (optional)
```

### 3.12 Terminal output helper (`appendToTerminal`, 1312-1338)
- Every line is prefixed with `[HH:MM:SS]` (`toLocaleTimeString`).
- The CSS class depends on the prefix: `[System]`/`[SYSTEM` → term-system; `[Error]` → term-error; `[OK]`/`[Success]` → term-good; anything else (raw data) → term-data.
- For ChartManager it only escapes `<`, then sends the HTML. The legacy element uses `textContent` and keeps 1000 lines at most. The terminal.html ChartManager shim keeps 2000.

### 3.13 Profile selector for recording (main app; `populateSerialProfileSelect`, 1365-1446)
Groups: "My Profiles" (`profile.ownerUid === currentUser.uid`), "Shared with Me" (`profile.sharedWith[uid] === 'edit'`), "Public Profiles (Admin)" (`visibility === 'public'` and the user is admin). If there are none: "No writable profiles found. Create one first." The name comes from `profile.name || profile.meta?.name || id`.

### 3.14 UI handlers (main app, 1452-1555)
Element ids: `serialStatus` (green #28a745 / red #dc3545), `serialConnectBtn`, `serialDisconnectBtn`, `startRecordingBtn`, `stopRecordingBtn`, `serialProfileSelect` (disabled while recording), `terminalSession` (shows the ms part of the session id), `enableRealtimeCheck`, and the modal `detectorSetupModal` (`showSerialTerminal` / `hideSerialTerminal`). Exported on `window`: see 1640-1657.

---

## 4. Standalone terminal (`public/terminal.html`)

- Loads Firebase compat SDK **10.7.1** (app, database, auth) from gstatic (11-13), then `js/config.js?v=5.0` and `js/serial-reader.js?v=5.0` (265, 513). The version label says "v5.0" (238).
- **Query params:** `?profile=<id>` (required to record; otherwise "[Error] No profile selected. Use ?profile=NAME in URL.") and `?realtime=1` to turn on Firebase realtime writes (345-347, 452). There is no profile picker.
- **Firebase init shim** (290-305): `localStorage.getItem('munra_firebase_url')`, if set, overrides `databaseURL` ("Respects dynamic DB URL from localStorage (set via admin panel)"). It initializes the default app once.
- **Shims** so serial-reader.js runs standalone: `UIManager.showToast` (echoes to the terminal), `DataManager` (`pushLocalRealtime` no-op), `ChartManager.appendTerminalLine` (2000-line cap), `ProfileManager`, `UploadManager` no-ops (268-331).
- **Compatibility banner** when `navigator.serial` is missing: "WebSocket Bridge Mode", 3 steps, a download link to `tools/serial_bridge.py`, and "Data is also saved locally by the bridge (no minicom needed)". The connect button is **not** disabled. Comment: "DO NOT disable the connect button — WebSocket bridge works!" (355-385).
- **Auth:** `onAuthStateChanged` shows the email, or "[System] Not logged in — data will NOT be saved to Firebase." and puts "NOT LOGGED IN" in red (395-405). There is no login UI on this page; it relies on the persisted Firebase auth session.
- **Connect** (408-436): it calls `connectSerialPort()` and shows "Connected (USB)" or "Connected (Bridge)". Errors are printed line by line. If the message contains `NO SERIAL PORT`, `driver` or `Device Manager`, the help panel opens automatically.
- **Help panel** (176-232): quick start, driver links (CH340/CP2102/FTDI), macOS/Linux tips, other issues, bridge steps.
- **Status pill:** disconnected (red), connected (green), recording (yellow, pulsing).
- **Info bar** updated every 1 s while recording, from the global `minuteData` (484-509): Events = `eventCount` of the current minute bucket; SiPM avg (1 decimal); Temp avg (1 decimal); Pressure avg (0 decimals); Session = ms part of the id. Placeholders are `—`.
- Stop resets the pill to "Connected". Disconnect stops the info updater.
- terminal.html does **not** call `startRealtimeCleanup`/`stopRealtimeCleanup`. Only prune-on-write applies there.

---

## 5. File import and export (`public/js/upload-manager.js`)

### 5.1 Session file entry (`handleSessionFile`, 16-31; `_processSession`, 33-164)
- Requires a DB and a current profile ("Select a profile first"). Reads the file as text with FileReader. The input value is reset so the same file can be picked again.
- Lines: `content.trim().split('\n')`, keeping lines where `l.trim()` is non-empty and `!l.startsWith('#')`. The `#` test is on the **untrimmed** line, and `\r` is not stripped explicitly (the per-token `split(/\s+/)` after `trim()` absorbs it).
- **JSON detection:** `content.trim()` starts with `{` or `[`. If so, it goes to `_uploadJSON` (5.3).

### 5.2 Raw log import
- **Format check:** the first remaining line is split on `\s+`. Fewer than 7 tokens gives "Unrecognised format — Need ≥7 columns" (48-52). A detector header line (`Event TimeStamp[ms] …`) passes this check because it has 9 or more tokens.
- **Base date from filename:** regex `/(\d{1,2})-(\d{1,2})-(\d{4})/` read as **D-M-YYYY**. It becomes `new Date(Y, M-1, D)` (local midnight). With no match it uses **today at local midnight** and prints "No date in filename, using today" (56-65).
- **Timestamp range pass** (69-78): for every line, `ts = parseFloat(token[1])`. It tracks min/max of the valid values and counts valid/invalid. With 0 valid it prints "No valid events found". Invalid lines (for example the header, where token[1] = `TimeStamp[ms]`) are counted as "Ignored lines".
- **Time reconstruction** (82-95), exact:
  ```js
  const norm = range > 0 ? (rel - minTs) / range : 0;
  const absSec = baseSec + Math.floor(norm * 86400);
  const mKey = Math.floor(absSec / 60) * 60;
  ```
  The detector-relative timestamps (column 1) are **linearly rescaled so the file's first to last event spans exactly 24 h (86400 s)** from local midnight of the base date, whatever the real elapsed time (for example 111753 ms) was. If every timestamp is equal, all events land at `baseSec`.
- **Column mapping in import** (97-100). This mapping differs from live format A:

| Token | Import uses it as | Live format A meaning |
|---|---|---|
| 1 | relative time (see above) | detector timestamp ms |
| 2 | `sipm` (`parseFloat \|\| 0`) | ADC1 raw |
| 5 | `pressure` | pressure Pa |
| 6 | `temp` | temp °C |
| 7 | `deadtime` (raw, **no /1e6**) | deadtime µs |
| 8 | not read (coincident flag ignored) | coincident |

  Lines with fewer than 7 tokens or a NaN token[1] are skipped (89-91).
- **Per-minute accumulation** (102-111): `ec++` **and `cc++` for every event**, so `cc == ec`. sipm sum/min/max. `tp` and `pr` = **last value seen** in the minute (not averaged). `dtSum += deadtime`.
- **Final record** (121-134):

| Field | Computation |
|---|---|
| `ts` | minute key, Unix seconds |
| `ts_iso` | `new Date(ts*1000).toISOString()` |
| `ec`, `cc` | counts (equal) |
| `sm` | `round(sipmSum/ec*10)/10`, 0 if ec=0 |
| `sn`, `sx` | raw min/max (**not rounded**), 0 if ±Infinity |
| `tp`, `pr` | last value in the minute |
| `dt` | `Math.round(dtSum)`, the **sum** of raw deadtime values in the minute (µs units, not averaged) |

  First and last partial minutes are **not** discarded on import.
- **Session id** (137-138): `YYYYMMDD_HHMMSS` from the **local** time of the first minute key (no `session_` prefix).
- **Write** (145-149): `profiles/{profile}/sessions/{sid}` `.set({ meta: { uploaded_at: ISO, source_file: filename, total_events: valid, total_minutes: mCount }, minutes: finalMinutes })`. This is **one set, which overwrites an existing session with the same id**. There are no `startTime`/`status` fields and no batching (one write).
- **Verification** (151-159): it reads the node back. If `Object.keys(v.minutes).length === mCount` it reports "Upload completed!", otherwise "Partial upload — Verification count mismatch". Errors give "Upload failed".
- Progress bar steps: 10 → 15 → 20 → 30 → (30-70 during aggregation, yielding every `max(1, floor(total/20))` lines) → 70 → 80 → 95 → 100.
- Observation (from code reading): the bridge's local file (2.5) has lines like `2026-01-01 12:00:00.123\t<raw>`. Whitespace splitting makes token[0] the date and token[1] the time-of-day (`parseFloat("12:00:00.123")` = 12), so all detector columns shift by two in import. No code path strips the bridge prefix.

### 5.3 JSON session import (`_uploadJSON`, 167-203)
- Accepted shapes: `{minutes: {...}}` (uses `Object.values(minutes)`), a top-level array, or a single object (wrapped).
- Keeps entries with a truthy `ts` or `timestamp`, and copies `timestamp` into `ts` if `ts` is missing. With none: "No entries with valid timestamps".
- Session id `YYYYMMDD_HHMMSS` from `valid[0].ts * 1000`, so `ts` is assumed to be in seconds. It uses the first entry in iteration order, not the minimum.
- Minutes are keyed by `e.ts.toString()`. Entries are stored **unchanged** (no field validation or renaming).
- Write: `profiles/{profile}/sessions/{sid}` `.set({ meta: { uploaded_at, source_file, total_minutes }, minutes })`. Verification only checks that `v.minutes` exists.

### 5.4 Profile JSON import (`handleProfileFile` / `_processProfileJSON`, 206-273)
- Only `.json` files are accepted ("Only JSON supported").
- If the root has `meta`, `sessions` or `name`, it is a single profile. The user is prompted for an ID (default `imported_profile`), sanitized as `toLowerCase().replace(/[^a-z0-9]/g,'_')`.
- Otherwise the root is a map of profiles. With one key, that key is used. With several keys, the user is prompted for an ID or `all`. `all` writes every `profiles/{k}` with `.set` **without an overwrite confirmation**, then reloads profiles.
- Single profile: it counts sessions and minutes. If `profiles/{pid}` exists, it asks `confirm('"pid" exists. Overwrite?')`. If both `name` and `meta` are missing, it adds `name=pid` and `meta={name, imported_at}`. Then `.set` (full overwrite), reload, and `selectProfile(pid)` after 400 ms.

### 5.5 CSV export (`exportAll`, 276-293)
- Header: `Timestamp,DateTime,Session,Events,Muons,Temperature,Pressure,SiPM_Avg,SiPM_Min,SiPM_Max,DeadTime`.
- Rows from `DataManager.getAllData()`: `d.timestamp` (seconds) and ISO from `timestamp*1000`, then session, ec, cc, tp, pr, sm, sn, sx, dt, each as `value || ''`. Zero values are exported as **empty** cells.
- File name `munhub_export_{profile}_{YYYY-MM-DD}.csv`, as a Blob `text/csv`.

---

## 6. Constants and thresholds (consolidated)

| Constant | Value | Where |
|---|---|---|
| Baud / framing | 9600, 8N1, no flow control | serial-reader.js:343-349; serial_bridge.py:89-92,164-174 |
| Bridge WS | `ws://localhost:8765` | serial-reader.js:64; serial_bridge.py:87-88 |
| Bridge connect timeout | 3000 ms | serial-reader.js:406 |
| Bridge poll sleep / error backoff | 10 ms / 2 s (SerialException) / 0.5 s (other) | serial_bridge.py:281,286,289 |
| Minimum tokens, format A | 7 | serial-reader.js:1018 |
| Minimum fields, CSV | 5 | serial-reader.js:1072 |
| Minimum line length | 5 chars and at least 1 digit | serial-reader.js:834 |
| Deadtime conversion | µs / 1 000 000 | serial-reader.js:1044 |
| Minute key | `floor(Date.now()/60000)*60` s | serial-reader.js:572,890,1154 |
| Latest throttle | 1000 ms | serial-reader.js:1245 |
| Latest error log cadence | 1st and every 10th | serial-reader.js:1268-1278 |
| Progress log cadence | every 100 lines (browser), 500 (bridge) | serial-reader.js:702,778; serial_bridge.py:247,276 |
| Rounding | sm/sn/sx/tp 0.1; pr integer; dt 0.001 | serial-reader.js:1161-1166 |
| `PERF.CLEANUP_INTERVAL_MS` | 300 000 (5 min) | config.js:34 |
| `PERF.REALTIME_RETENTION_MS` | 480 000 (8 min) | config.js:35 |
| `PERF.REALTIME_LIMIT` | 5000 (not used in these files) | config.js:36 |
| `PERF.MAX_CHART_POINTS` / `CHART_THROTTLE_MS` / `TIME_AXIS_INTERVAL_MS` / `ADMIN_CACHE_TTL_MS` / `CHART_EDGE_BUFFER_MS` | 500 / 1000 / 10 000 / 30 000 / 120 000 | config.js:31-38 |
| Final cleanup after stop | 60 000 ms | serial-reader.js:1619 |
| `GAP_THRESHOLD_MS` | 120 000 (2 min) | config.js:127 |
| Terminal line caps | 1000 (legacy element), 2000 (terminal.html) | serial-reader.js:1334; terminal.html:325,341 |
| Upload: day span for rescaling | 86400 s | upload-manager.js:94 |
| App version | `5.4.2-rc`, build "Jul 2026" | config.js:10-12 |
| Firebase project | `munhub-1`, RTDB `https://munhub-1-default-rtdb.firebaseio.com` (web apiKey public, comment says protected by rules and key restrictions) | config.js:15-27 |
| DB URL override | `localStorage['munra_firebase_url']` | terminal.html:294 |

config.js also defines chart colours, `CHART_DEFAULTS` (dotSize 3, barWidth 0.85, tension 0.4), `CHART_TYPES`, `TIME_RANGES` (1, 5, 15, 30, 60, 360, 720, 1440, 4320, 10080, 20160, 43200 minutes, 'all', 'custom') and `CHART_INFO` texts. The "temp" info text says pressure is in **hPa**, while it is stored in Pa. The deadtime text says "Percentage … High dead time (>10%)".

---

## 7. Edge cases and behaviours worth checking for parity (checklist)

1. Header line (`Event TimeStamp[ms] …`) is echoed but not counted as an event (829).
2. Any line starting with a letter, or containing `[`, `Event` or `TimeStamp`, is rejected before format detection.
3. Glued records `…0 COSMIC488 1059953…` are split, **Web Serial path only** (676).
4. `\r\n` endings are handled by `trim()`.
5. Columns 7-9 are optional in format A (default 0). Non-numeric values become 0 and are included in averages.
6. Deadtime µs ÷ 1e6, averaged per event, 3 decimals.
7. `cc` counts only `coincident === 1`.
8. The host clock gives timestamps and minute buckets. The detector timestamp and event id are discarded.
9. The first event of a new minute is attributed to the previous minute (aggregate-then-check order).
10. Minutes are closed only when a line arrives. With no data there is no record, and a late line closes the stale bucket under the old key.
11. The first (partial) and last (partial) minute of every recording are discarded, including on loop exit after unplug.
12. A minute with `ec = 0` is never written. `tp`/`pr`/`dt` are null only when there are no non-null values (impossible for format A).
13. Minute writes use `.set`, fire-and-forget, with no retry and no local persistence beyond the SDK queue.
14. `latest` is written at most once per second; its `ts` is in seconds and its `ec` is the running count of the open minute.
15. Realtime writes are optional, keyed by ms (same-ms collisions overwrite), pruned to 8 min by write-triggered and timer-triggered passes, at most once per 5 min.
16. The session node is created before reading starts (awaited; PERMISSION_DENIED gets a specific message). `status`/`endTime` are only set by an explicit stop.
17. There is no auto-reconnect in either mode. A bridge disconnect while recording leaves `isRecording` true.
18. The bridge forwards to all clients, keeps a local timestamped raw file even with no client, and drops lines for the browser when none is connected.
19. Upload import: D-M-YYYY filename date, 24 h rescaling of the relative timestamps, sipm from column 2, `cc = ec`, tp/pr = last value, dt = rounded raw sum, `.set` overwrite of `sessions/{YYYYMMDD_HHMMSS}`, read-back verification.

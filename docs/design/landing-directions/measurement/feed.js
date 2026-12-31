// The detector at USFQ, read as it records: public, read-only, in small requests, and only while the page is seen.
// Until it answers, or if it cannot, the page shows data recorded earlier and says so.
const BASE = "https://munhub-1-default-rtdb.firebaseio.com/profiles/hs_500a_2";
const BY_KEY = `orderBy=${encodeURIComponent('"$key"')}`;
const POLL = 10_000, QUIET = 3 * 60_000, FIRST_EVENTS = 240;

export const recorded = fetch("../figure/data/record.json").then((r) => r.json());

/** state: "connecting", "live", "quiet" (it answers, with nothing recent) or "unavailable". */
export const feed = { state: "connecting", live: false, minutes: [], events: [], delay: 0, added: 0 };
const listeners = new Set();
export const onFeed = (fn) => { listeners.add(fn); fn(feed); };
const tell = () => listeners.forEach((fn) => fn(feed));

async function ask(path, query) {
  const r = await fetch(`${BASE}/${path}.json?${query}`, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`the detector's record answered ${r.status}`);
  return (await r.json()) ?? {};
}
const readMinutes = (raw) => Object.entries(raw)
  .filter(([k, v]) => +k > 0 && Number.isInteger(v?.ec) && v.ec >= 0)
  .map(([k, v]) => ({ t: +k, c: v.ec, hpa: v.pr > 0 ? v.pr / 100 : null, temp: v.tp ?? null, dead: v.dt ?? null, mv: v.sm ?? null }))
  .sort((a, b) => a.t - b.t);
const readEvents = (raw) => Object.values(raw)
  .filter((v) => v?.ts > 0)
  .map((v) => ({ ts: v.ts, mv: v.sipm ?? null, hpa: v.pressure > 0 ? v.pressure / 100 : null, temp: v.temp ?? null }))
  .sort((a, b) => a.ts - b.ts);

let session = null, nextMinute = 0, busy = false, failures = 0, nextTry = 0;
const FAILURES = 3, WAIT = 60_000, SOON = 1200; // one slow answer changes nothing, before or after going live; a detector that is not recording is asked once a minute

async function first() {
  // The newest session that holds minutes; one that was opened and never recorded is skipped.
  const keys = Object.keys(await ask("sessions", "shallow=true")).sort().reverse();
  for (const key of keys.slice(0, 4)) {
    const minutes = readMinutes(await ask(`sessions/${key}/minutes`, `${BY_KEY}&limitToLast=60`));
    if (minutes.length) { session = key; return minutes; }
  }
  return [];
}

async function poll() {
  if (busy || document.hidden || Date.now() < nextTry) return;
  busy = true;
  try {
    const now = Date.now(), fresh = !feed.live;
    // Before the full window, one event tells whether the detector is recording.
    if (fresh) {
      const newest = readEvents(await ask("realtime", `${BY_KEY}&limitToLast=1`))[0]?.ts ?? 0;
      if (now - newest > QUIET) { nextTry = Date.now() + WAIT; await fallback("quiet"); busy = false; return tell(); }
    }
    const last = fresh ? null : feed.events.at(-1)?.ts;
    const [events, minutes] = await Promise.all([
      ask("realtime", last ? `${BY_KEY}&startAt=${encodeURIComponent(`"${last + 1}"`)}&limitToFirst=1000` : `${BY_KEY}&limitToLast=${FIRST_EVENTS}`).then(readEvents),
      session === null ? first() : now > nextMinute ? ask(`sessions/${session}/minutes`, `${BY_KEY}&startAt=${encodeURIComponent(`"${(feed.minutes.at(-1)?.t ?? 0) + 1}"`)}&limitToFirst=60`).then(readMinutes) : [],
    ]);
    if (now > nextMinute) nextMinute = now + 30_000;
    const all = fresh ? events : [...feed.events, ...events];
    const newest = all.at(-1)?.ts ?? 0;
    if (Date.now() - newest <= QUIET) {
      if (fresh) { feed.minutes = []; feed.delay = Math.min(Math.max(Date.now() - newest, 0) + POLL + 5000, 60_000); }
      feed.events = all.slice(-1500);
      const have = new Set(feed.minutes.map((m) => m.t));
      const add = minutes.filter((m) => !have.has(m.t));
      if (!fresh) feed.added += add.length;
      feed.minutes = [...feed.minutes, ...add].slice(-60);
      feed.live = true;
      failures = 0;
      feed.state = "live";
    } else { session = null; nextTry = Date.now() + WAIT; await fallback("quiet"); }
  } catch {
    if (++failures < FAILURES) { if (!feed.live) setTimeout(poll, SOON * failures); } else { session = null; failures = 0; nextTry = Date.now() + WAIT; await fallback("unavailable"); }
  }
  busy = false;
  tell();
}

/** The last hour of the recorded file, played again from its end; every figure that shows it says it is recorded. */
async function fallback(state) {
  feed.state = state;
  if (feed.events.length && !feed.live) return;
  const r = await recorded;
  if (state === "connecting" && feed.live) return;
  feed.live = false;
  feed.minutes = r.hour;
  feed.events = r.events.at.map((d, i) => ({ ts: r.events.start + d, mv: r.events.mv[i], hpa: null, temp: null }));
  feed.delay = Date.now() - (r.events.start + 90_000);
}

/** The instant being shown: a little behind the detector, so each detection has arrived before its turn. */
export function shownNow() {
  if (!feed.events.length) return null;
  if (!feed.live && Date.now() - feed.delay > feed.events.at(-1).ts) feed.delay = Date.now() - (feed.events[0].ts + 60_000);
  return Date.now() - feed.delay;
}
fallback("connecting").then(tell); // never empty: the last recorded hour, labelled, until the detector answers
poll();
setInterval(poll, POLL);
document.addEventListener("visibilitychange", poll);

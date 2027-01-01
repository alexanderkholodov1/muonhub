// Writes ../data/history.json (every hour of the recording, from an export of the public v5 profiles) and
// ../data/recent.json (the last day by the minute and the last minutes detection by detection, read once from the public
// record). They are what the detector module shows when the live record does not answer. Nothing is corrected.
// Run: node capture.mjs <export.json>
import { readFileSync, writeFileSync } from "node:fs";
const KEY = "hs_500a_2", BASE = `https://munhub-1-default-rtdb.firebaseio.com/profiles/${KEY}`;
const ask = async (path, query) => (await fetch(`${BASE}/${path}.json?${query}`, { signal: AbortSignal.timeout(20000) })).json();
const by = "orderBy=%22%24key%22", from = (v) => `startAt=%22${v}%22`;
const FIELDS = ["ec", "cc", "sm", "sn", "sx", "tp", "pr", "dt"];

const sessions = JSON.parse(readFileSync(process.argv[2], "utf8")).profiles[KEY].sessions;
const newest = Object.keys(await ask("sessions", "shallow=true")).sort().at(-1);
const now = Date.now();
const day = await ask(`sessions/${newest}/minutes`, `${by}&${from(Math.floor(now / 1000) - 86400)}`);
const events = Object.values(await ask("realtime", `${by}&${from(now - 420_000)}`)).sort((a, b) => a.ts - b.ts);

const all = Object.assign({}, ...Object.values(sessions).map((s) => s.minutes ?? {}), day);
const hours = new Map();
for (const [t, m] of Object.entries(all)) {
  const h = Math.floor(t / 3600) * 3600;
  if (!hours.has(h)) hours.set(h, []);
  hours.get(h).push(m);
}
const mean = (v, k, d) => +(v.reduce((s, m) => s + m[k], 0) / v.length).toFixed(d);
const rows = [...hours].sort((a, b) => a[0] - b[0]).map(([t, v]) => [t, mean(v, "ec", 2), mean(v, "cc", 2), mean(v, "sm", 3), Math.min(...v.map((m) => m.sn)), Math.max(...v.map((m) => m.sx)), mean(v, "tp", 2), mean(v, "pr", 0), mean(v, "dt", 5)]);
writeFileSync("../data/history.json", JSON.stringify({ step: 3600, fields: ["t", ...FIELDS], rows }));
writeFileSync("../data/recent.json", JSON.stringify({
  fields: ["t", ...FIELDS],
  minutes: Object.entries(day).map(([t, m]) => [+t, ...FIELDS.map((f) => m[f] ?? null)]).sort((a, b) => a[0] - b[0]),
  eventFields: ["ts", "sipm", "temp", "pressure", "deadtime", "coincident"],
  events: events.map((e) => [e.ts, e.sipm ?? null, e.temp ?? null, e.pressure ?? null, e.deadtime ?? null, e.coincident ?? 0]),
}));
console.log(rows.length, "hours,", Object.keys(day).length, "minutes,", events.length, "detections over", (events.at(-1).ts - events[0].ts) / 1000, "s");

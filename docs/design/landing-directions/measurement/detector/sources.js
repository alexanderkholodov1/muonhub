// Where a detector module gets its data. Every source has the same shape, so the module and the page never know which one
// they are showing:
//   state      "live" | "recorded" | "synthetic", and `label`, how to say it
//   minutes    [{ t, ec, cc, sm, sn, sx, tp, pr, dt }], one per complete minute, t in seconds
//   events     [{ ts, sipm, temp, pressure, deadtime, coincident }], one per detection, ts in milliseconds
//   now()      the instant being shown
//   want(min)  asks for that many minutes back; resolves when they are there
//   long()     hours of the whole recording, for the ranges of days
//   on(fn)     calls fn when something changes; returns how to stop
const FIELDS = ["t", "ec", "cc", "sm", "sn", "sx", "tp", "pr", "dt"];
const EVENT = ["ts", "sipm", "temp", "pressure", "deadtime", "coincident"];
const rowsOf = (names, rows) => rows.map((r) => Object.fromEntries(names.map((n, i) => [n, r[i]])));

function base(more) {
  const listeners = new Set();
  return {
    minutes: [], events: [], state: "recorded", label: "",
    on(fn) { listeners.add(fn); fn(this); return () => listeners.delete(fn); },
    tell() { listeners.forEach((fn) => fn(this)); },
    want: async () => {}, long: async () => [],
    ...more,
  };
}

/** Data recorded earlier, played again from its last minutes, on the clock of when it was recorded. */
export function recorded({ recent, history, place = "", zone }) {
  const s = base({ place, zone, state: "recorded" });
  let start = 0, from = 0, end = 0, hours = null;
  s.ready = fetch(recent).then((r) => r.json()).then((d) => {
    s.minutes = rowsOf(d.fields, d.minutes);
    s.all = rowsOf(d.eventFields, d.events);
    end = s.all.at(-1).ts; from = Math.max(s.all[0].ts + 300_000, end - 120_000); start = Date.now();
    s.events = s.all;
    s.label = `Recorded on ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: zone }).format(end)}`;
    s.tell();
  });
  s.now = () => (start ? from + ((Date.now() - start) % (end - from)) : Date.now());
  s.long = () => (hours ??= fetch(history).then((r) => r.json()).then((d) => rowsOf(d.fields, d.rows)));
  return s;
}

/** A public v5 profile, read-only, as it records. Shows `before` until it answers and whenever it stops. */
export function live({ url, before, place = "", poll = 6000 }) {
  const s = base({ place, before, zone: before.zone });
  const by = "orderBy=%22%24key%22", from = (v) => `startAt=%22${v}%22`;
  const ask = async (path, query, wait = 10_000) => {
    const r = await fetch(`${url}/${path}.json?${query}`, { signal: AbortSignal.timeout(wait) });
    if (!r.ok) throw new Error(`the record answered ${r.status}`);
    return (await r.json()) ?? {};
  };
  const eventsOf = (raw) => Object.values(raw).filter((e) => e?.ts > 0).sort((a, b) => a.ts - b.ts);
  const minutesOf = (raw) => Object.entries(raw).filter(([k, m]) => +k > 0 && m?.ec >= 0).map(([k, m]) => ({ t: +k, ...m })).sort((a, b) => a.t - b.t);
  const merge = (a, b, key) => { const seen = new Set(a.map((x) => x[key])); return [...a, ...b.filter((x) => !seen.has(x[key]))].sort((x, y) => x[key] - y[key]); };
  const QUIET = 180_000;
  let asked = 0, on = false, session = null, delay = 0, timer = 0, tries = 0, back = 5, own = { minutes: [], events: [] }, nextMinute = 0;

  const show = () => {
    const src = on ? own : before;
    s.minutes = src.minutes; s.events = src.events;
    s.state = on ? "live" : before.state; s.label = on ? "Recording now" : before.label;
    s.tell();
  };
  s.now = () => (on ? Date.now() - delay : before.now());
  before.on(() => { if (!on) show(); });

  async function step() {
    clearTimeout(timer);
    if (document.hidden) return;
    let wait = poll;
    try {
      const now = Date.now();
      if (!on) {
        const recent = eventsOf(await ask("realtime", `${by}&${from(now - 330_000)}`)); // the whole five minutes, so nothing is seen half full
        const newest = recent.at(-1)?.ts ?? 0;
        if (now - newest > QUIET) throw new Error("quiet");
        session ??= Object.keys(await ask("sessions", "shallow=true")).sort().at(-1);
        own = { events: recent, minutes: minutesOf(await ask(`sessions/${session}/minutes`, `${by}&limitToLast=${back + 15}`)) };
        delay = Math.max(0, Date.now() - newest) + poll + 2500;
        on = true; asked = 1;
      } else {
        const last = own.events.at(-1)?.ts ?? now - 60_000;
        const [e, m] = await Promise.all([
          ask("realtime", `${by}&${from(last + 1)}`).then(eventsOf),
          now > nextMinute ? ask(`sessions/${session}/minutes`, `${by}&${from((own.minutes.at(-1)?.t ?? 0) + 1)}`).then(minutesOf) : [],
        ]);
        if (now > nextMinute) nextMinute = now + 20_000;
        own.events = merge(own.events, e, "ts").filter((x) => x.ts > now - 480_000);
        own.minutes = merge(own.minutes, m, "t");
        if (now - own.events.at(-1)?.ts > QUIET || !own.events.length) { on = false; session = null; }
      }
      tries = 0;
      show();
    } catch {
      // One slow answer changes nothing on the page; the next try comes soon, then less often.
      if (++tries >= 3 && on) { on = false; session = null; show(); }
      wait = Math.min(60_000, 3000 * 2 ** Math.min(tries - 1, 5));
    }
    timer = setTimeout(step, wait);
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) step(); });
  before.ready?.then(step, step);

  // The five minutes of detections and the longer ranges are asked for only when somebody looks at them.
  s.want = async (minutes) => {
    if (!on) return;
    const now = Date.now();
    if (minutes <= 5 && !asked) {
      asked = 1;
      try { own.events = merge(eventsOf(await ask("realtime", `${by}&${from(now - 330_000)}&endAt=%22${own.events[0].ts - 1}%22`)), own.events, "ts"); } catch { asked = 0; }
    }
    const oldest = own.minutes[0]?.t ?? now / 1000;
    if (minutes <= 1440 && now / 1000 - oldest < minutes * 60) {
      const more = minutesOf(await ask(`sessions/${session}/minutes`, `${by}&${from(Math.floor(now / 1000 - minutes * 60 - 120))}&endAt=%22${oldest - 1}%22`, 20_000));
      own.minutes = merge(more, own.minutes, "t");
      back = Math.max(back, minutes);
    }
    show();
  };
  s.long = () => before.long();
  return s;
}

/** Invented data shaped like a detector's, for a page with no record at hand. It always says so. */
export function synthetic({ rate = 147, place = "Synthetic detector" } = {}) {
  const s = base({ place, state: "synthetic", label: "Synthetic data" });
  const g = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(6.2832 * Math.random());
  const air = (ts) => ({ temp: +(30.6 + 0.5 * Math.sin(ts / 1.4e7)).toFixed(1), pressure: 76560 + 190 * Math.cos(ts / 6.9e6) });
  const minute = (t) => { const ec = Math.round(rate + Math.sqrt(rate) * g()), a = air(t * 1000); return { t, ec, cc: 0, sm: +(1.1 + 0.12 * g()).toFixed(2), sn: 0.3, sx: +(4 + 9 * Math.random() ** 2).toFixed(1), tp: a.temp, pr: a.pressure, dt: +(0.038 + 0.002 * g()).toFixed(3) }; };
  const event = (ts) => ({ ts, sipm: +Math.max(0.3, Math.exp(-0.35 + 0.75 * g())).toFixed(1), ...air(ts), deadtime: -0.038 * Math.log(1 - Math.random()), coincident: 0 });
  const gap = () => (-Math.log(1 - Math.random()) * 60_000) / rate;
  const t1 = Math.floor(Date.now() / 60_000) * 60;
  for (let t = t1 - 86400; t < t1; t += 60) s.minutes.push(minute(t));
  let next = Date.now() - 330_000;
  const run = () => {
    const now = Date.now();
    while (next < now) { s.events.push(event(Math.round(next))); next += gap(); }
    s.events = s.events.filter((e) => e.ts > now - 480_000);
    while ((s.minutes.at(-1).t + 120) * 1000 <= now) s.minutes.push(minute(s.minutes.at(-1).t + 60));
    s.tell();
  };
  run();
  setInterval(run, 1000);
  s.now = () => Date.now();
  s.ready = Promise.resolve();
  s.long = async () => Array.from({ length: 720 }, (_, i) => { const m = minute(t1 - (720 - i) * 3600); return { ...m, ec: +(rate + Math.sqrt(rate / 60) * g()).toFixed(2) }; });
  return s;
}

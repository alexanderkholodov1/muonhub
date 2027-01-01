/* The physics the page uses. Pure functions; every simulated number and every drawn shower comes from here. */
(function () {
  "use strict";
  const GROUND = 2.4; // km, height of the USFQ station
  const depth = (h) => 1033 * Math.exp(-h / 7.8); // g/cm2 of air above a height in km
  const height = (x) => 7.8 * Math.log(1033 / x);
  const exp = (m) => -m * Math.log(1 - Math.random());
  const normal = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

  /* A simplified air shower (Heitler's branching in a real atmosphere). Lengths are measured in air crossed,
     so it starts between 15 and 20 km most of the time. Sideways spread is exaggerated to be seen.
     Returns lines [kind, x0, h0, x1, h1]; kind 0 = nuclear core, 1 = electrons and photons, 2 = muons. */
  function shower(logE, x, slope, limit) {
    const E0 = Math.pow(10, logE - 9), cut = Math.max(4, E0 / 1400), soft = Math.max(30, E0 / 700);
    const lines = [], top = 22, ground = GROUND;
    const h1 = height(depth(top) + 25 + exp(62));
    const xAt = (x0, s, from, to) => x0 + s * (from - to);
    lines.push([0, x, top, xAt(x, slope, top, h1), h1]);
    const todo = [[0, xAt(x, slope, top, h1), h1, slope, E0]];
    while (todo.length && lines.length < limit) {
      const [kind, px, ph, s, E] = todo.splice(Math.floor(Math.random() * Math.min(todo.length, 40)), 1)[0];
      if (kind === 0) {
        const n = 5 + Math.round(Math.log10(E));
        let left = E;
        for (let i = 0; i < n; i++) {
          const e = i === n - 1 ? left : left * Math.random() * 0.42; left -= e;
          const neutral = Math.random() < 1 / 3;
          const a = s + normal() * (neutral ? 0.05 : 0.09);
          if (neutral) { todo.push([1, px, ph, a, e]); continue; }
          if (e < soft) { lines.push([2, px, ph, xAt(px, a * 1.25, ph, ground), ground]); continue; }
          const h = Math.max(ground, height(depth(ph) + exp(105)));
          lines.push([0, px, ph, xAt(px, a, ph, h), h]);
          if (h > ground) todo.push([0, xAt(px, a, ph, h), h, a, e]);
        }
      } else {
        const h = Math.max(ground, height(depth(ph) + 12 + exp(24)));
        lines.push([1, px, ph, xAt(px, s, ph, h), h]);
        if (E > cut && h > ground) for (let i = 0; i < 2; i++) todo.push([1, xAt(px, s, ph, h), h, s + normal() * 0.055, E / 2]);
      }
    }
    return lines;
  }

  window.Physics = {
    GROUND, RATE: 2.4, shower,
    wait: (rate) => exp(1 / rate),
    // How far a muon born at rest-frame lifetime 2.197 us gets, in km: about 0.66 on Newton's clock,
    // about 25 at 4 GeV on Einstein's. Energy lost in the air is left out.
    reach: (relativity) => exp(relativity ? 25 : 0.66),
    // Approximate magnetic threshold (GV) by latitude: Stormer's cos^4 law, scaled to 12.5 GV at the Andean equator.
    threshold: (lat) => 12.5 * Math.pow(Math.cos((lat * Math.PI) / 180), 4),
    // Share of the atmosphere below a height in metres.
    below: (m) => 1 - Math.exp(-m / 8500),
  };
})();

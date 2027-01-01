/* The physics the page uses. Pure functions; every number the page shows as simulated comes from here. */
window.Physics = {
  RATE: 2.4, // charged particles per second through a 25 cm2 piece (about 144 a minute)
  // Direction of a particle crossing a horizontal face: intensity goes as cos^2, times the projected area.
  direction() {
    const c = Math.pow(1 - Math.random(), 0.25);
    const s = Math.sqrt(1 - c * c);
    const f = Math.random() * 2 * Math.PI;
    return [s * Math.cos(f), -c, s * Math.sin(f)];
  },
  // Waiting time to the next particle: they arrive at random (Poisson).
  wait(rate) { return -Math.log(1 - Math.random()) / rate; },
  normal() {
    return Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
  },
  // Share of the particles crossing one 5 x 5 cm piece that also cross another, `gap` cm below it.
  shared(gap, n) {
    let hit = 0;
    for (let i = 0; i < n; i++) {
      const d = this.direction();
      const x = Math.random() * 5 - 2.5 + (d[0] / -d[1]) * gap;
      const z = Math.random() * 5 - 2.5 + (d[2] / -d[1]) * gap;
      if (Math.abs(x) < 2.5 && Math.abs(z) < 2.5) hit++;
    }
    return hit / n;
  },
};

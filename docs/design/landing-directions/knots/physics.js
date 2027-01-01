/* The physics the page uses. Pure functions; every simulated number comes from here. */
window.Physics = {
  RATE: 2.4, // charged particles per second through a 25 cm2 detector, about 144 a minute
  wait(rate) { return -Math.log(1 - Math.random()) / rate; },
  normal() { return Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random()); },
  // A minute's count: Poisson, close to a normal for counts this large.
  minute() { return Math.max(0, Math.round(144 + Math.sqrt(144) * this.normal())); },
  // Relative error of a count kept for `minutes`: one over the square root of the count.
  error(minutes) { return 1 / Math.sqrt(144 * minutes); },
};

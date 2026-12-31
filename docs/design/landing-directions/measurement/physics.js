// Muons that reach a detector under rock. The spectrum is Gaisser's formula for muons at the ground; the least energy to
// cross the rock comes from a loss of 0.2 GeV and 4e-4 of the energy for each metre of water (standard rock). Good to some 20 %,
// enough to compare one direction with the next, which is all the page does with it.
const least = (mwe) => (0.2 / 4e-4) * (Math.exp(4e-4 * mwe) - 1); // GeV, for metres of water equivalent
const STEPS = 90;
export function flux(mwe, cos) {
  const from = Math.max(1, least(mwe)), k = Math.log(1e5 / from) / STEPS;
  let sum = 0;
  for (let i = 0; i < STEPS; i++) {
    const E = from * Math.exp((i + 0.5) * k);
    sum += 0.14 * E ** -2.7 * (1 / (1 + (1.1 * E * cos) / 115) + 0.054 / (1 + (1.1 * E * cos) / 850)) * E * k;
  }
  return sum;
}

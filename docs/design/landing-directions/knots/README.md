# Knots

A detector's record told as a khipu, the Andean way of keeping numbers in knotted cords. The page travels sideways
along one main cord: each hanging cord is a minute, its count tied in hundreds, tens and ones.

- **Colours:** cochineal `#b40f2e`, marigold `#f5a300`, indigo `#1b2470`, with undyed wool `#fff0d9`.
- **Type:** Caprasimo (titles), Familjen Grotesk (text). Both SIL OFL, licences in `fonts/`.
- **How it is drawn:** `yarn.js` shades cloth and plied cord in WebGL2; `main.js` moves the cords. No library.
- **Encoding:** as in decimal khipus: single knots for hundreds and tens, a long knot whose turns are the ones, a figure
  of eight for a lone one, no knot for zero. A missing minute must have no cord at all, never an empty one.
- **Simulated:** every count. `physics.js` holds the model. The live detector replaces the `feed` in `main.js`.

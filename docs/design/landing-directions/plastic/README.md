# Plastic

The detector's own material is the identity: blocks of fluorescent plastic on a printed table. The visitor sends
particles through them, stacks two to aim, and lays corrections over an untouched raw record as coloured sheets.

- **Colours:** orange `#ff560a`, lemon `#ddf300`, ultraviolet `#4524ff`, on daylight white and ink `#160f2e`.
- **Type:** Unbounded (titles), Rethink Sans (text). Both SIL OFL, licences in `fonts/`.
- **How it is drawn:** `gl.js` is a small ray tracer in one WebGL2 shader (refraction, absorption, coloured shadows). No library.
- **Simulated:** every number. `physics.js` holds the model (2.4 particles a second, Poisson, cos² directions). The live
  detector replaces the `feed` in `main.js`.

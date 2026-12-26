# The Fall

The page is the journey of a cosmic ray, from the top of the air to the detector at 2,400 m, seen as a bright printed
poster of the Andes. The visitor holds the sky to throw a ray, compares two clocks, moves the detector over the Earth.

- **Colours:** guava `#ff8f9c` to plum `#5c1257` for the sky, páramo green `#0c5b40`, sun `#ffdf3a`, fire `#ff3b1d`.
- **Type:** Big Shoulders (titles), Schibsted Grotesk (text). Both SIL OFL, licences in `fonts/`.
- **The mountains are real:** the relief south of Quito (Antisana, Cotopaxi and Illinizas among them), drawn from public
  elevation data with heights exaggerated about three times. Source: Terrain Tiles (NASA SRTM, GMTED2010), credited on
  the page. The clouds are invented. Images in `art/`, made by the scripts in `art/source/`.
- **How it is drawn:** images moved by a scroll-driven camera, and 2D canvas for particles. No library.
- **Simulated:** every count and shower. `physics.js` holds the models (Heitler branching in an exponential atmosphere,
  muon decay with and without time dilation, Størmer's cos⁴ threshold). The live detector replaces the `feed` in `main.js`.

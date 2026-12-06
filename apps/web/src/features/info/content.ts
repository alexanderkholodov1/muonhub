import type { MessageKey } from "@/i18n/t";

/** The versions of MuonHub, oldest first (README "History"); names are proper names, not translated. */
export const HISTORY: readonly { version: string; name: string; what: MessageKey }[] = [
  { version: "1.0", name: "MuNRa", what: "about.history.v1" },
  { version: "2.0", name: "MuNRa", what: "about.history.v2" },
  { version: "3.0 – 3.2", name: "MuNRa", what: "about.history.v3" },
  { version: "4.0 – 4.8", name: "MuNRa", what: "about.history.v4" },
  { version: "5.x", name: "MunHub", what: "about.history.v5" },
  { version: "6.0", name: "MuonHub", what: "about.history.v6" },
];

/** The science page's sources (THEORETICAL-FOUNDATION §13); citations stay in their language. */
export const REFERENCES: readonly { text: string; href?: string }[] = [
  { text: "Particle Data Group, Review of Particle Physics, section “Cosmic rays”." },
  {
    text: "Axani et al., “The CosmicWatch Desktop Muon Detector” (2018); CosmicWatch v3X (2025), arXiv:2508.12111.",
    href: "https://arxiv.org/abs/2508.12111",
  },
  { text: "Grieder, Cosmic Rays at Earth; Gaisser, Cosmic Rays and Particle Physics." },
  {
    text: "Gerontidou et al. (2021), “World grid of cosmic ray vertical cut-off rigidity for the last decade”, Adv. Space Res. 67, 2231–2240.",
    href: "https://doi.org/10.1016/j.asr.2021.01.011",
  },
  {
    text: "Maghrabi et al. (2023), “The Role of Atmospheric Pressure, Temperature, and Humidity on Cosmic Ray Muons at a Low Latitude Station”, Int. J. Astron. Astrophys. 13, 236–258.",
    href: "https://doi.org/10.4236/ijaa.2023.133013",
  },
  {
    text: "LAGO Collaboration; Santos (2021), barometric coefficient. De Mendonça et al. (2016), Global Muon Detector Network. Maghrabi et al. (KAAU, Jeddah); Wang & Lee (1967), Hong Kong.",
  },
  {
    text: "Banglieng et al. / PSNM Collaboration, Princess Sirindhorn Neutron Monitor at Doi Inthanon, Thailand (cutoff ≈ 17 GV), arXiv:2605.15696.",
    href: "https://arxiv.org/abs/2605.15696",
  },
  { text: "NMDB (Neutron Monitor Database), NOAA Space Weather Prediction Center, NASA DONKI." },
];

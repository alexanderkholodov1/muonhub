/**
 * English UI strings of muography (spec 0096 FR19), spread into the main catalogue (`en.ts`) so the
 * keys stay one type. Spanish comes with the translations, after approval.
 */
export const enMuography = {
  "nav.muography": "Muography",
  "muography.title": "Muography",
  "muography.lead":
    "A muograph counts muons that cross its stations from each direction. Comparing a target (a hill, a building, a block) with the open sky gives the fraction of muons that got through, and from it the amount of matter in the way.",
  "muography.notice":
    "The muograph's output format, geometry and dead time are assumed until the real instrument is identified. Live time is nominal (60 s per complete minute). The flux model is extrapolated to 2400 m with a 20 % normalization uncertainty. The validation so far is self-consistency against the simulator, not a physical measurement.",
  "muography.source": "Data",
  "muography.source.sim": "Virtual muograph (synthetic)",
  "muography.source.stream": "A muograph stream",
  "muography.sim.skyHours": "Open-sky hours",
  "muography.sim.targetHours": "Target hours",
  "muography.sim.opacity": "Target opacity (g/cm², standard rock)",
  "muography.sim.seed": "Seed",
  "muography.sim.run": "Simulate",
  "muography.sim.running": "Simulating and reconstructing…",
  "muography.sim.synthetic": "Synthetic data from the virtual muograph; nothing is stored.",
  "muography.stream.choose": "Choose…",
  "muography.stream.none":
    "None of your stations has a muograph yet. A muograph is added like any other device, with the muograph device type.",
  "muography.stream.sky": "Open-sky period",
  "muography.stream.target": "Target period (optional)",
  "muography.stream.from": "From",
  "muography.stream.to": "To",
  "muography.stream.load": "Load",
  "muography.stream.noHours": "No muography hours in the open-sky period.",
  "muography.stream.overlap":
    "{count} hours are in both periods. The open sky and the target must be measured at different times.",
  "muography.stream.skipped":
    "{count} hours were left out: only hours of one telescope, pointing and reconstruction can be combined.",
  "muography.exposure": "Exposure",
  "muography.exposure.sky": "Open sky: {hours} h, {tracks} tracks",
  "muography.exposure.target": "Target: {hours} h, {tracks} tracks",
  "muography.exposure.accidentals":
    "Accidental tracks (chance coincidences): {sky} of the open sky, {target} of the target. They are not subtracted; behind a thick target they make it look more transparent.",
  "muography.hits": "Hits per plane",
  "muography.hits.note":
    "A dead or noisy strip shows here first. Planes: station, then X or Y strips.",
  "muography.hits.plane": "Station {station} {axis}",
  "muography.hits.total": "{count} hits",
  "muography.side": "Track side views",
  "muography.side.note":
    "The first reconstructed tracks of the simulation, seen from the side: strip centres at each station.",
  "muography.side.xz": "X–Z view",
  "muography.side.yz": "Y–Z view",
  "muography.openSky": "Open sky against the model",
  "muography.openSky.note":
    "Observed track rate per direction against the flux model folded with the telescope's acceptance. The p-value is about the shape only; the normalization must also be near 1, within the 20 % the model itself is uncertain.",
  "muography.openSky.observed": "Observed (tracks/h)",
  "muography.openSky.expected": "Expected (tracks/h)",
  "muography.openSky.normalization": "Normalization",
  "muography.openSky.p": "Deviance p-value",
  "muography.openSky.total": "Expected total",
  "muography.transmission": "Transmission",
  "muography.transmission.note":
    "Target rate over open-sky rate per direction, with 68 % Clopper–Pearson intervals (exact for few counts).",
  "muography.transmission.none": "Add a target period to see transmission and opacity.",
  "muography.opacity": "Opacity (g/cm², standard rock)",
  "muography.opacity.note":
    "First-order opacity from the transmission of each direction, assuming standard rock. An empty cell has no value: point at it to see the limit the data give, if any. The interval counts tracks only. The model of the open sky adds an error of its own: at sea level, another published model gives lower values, by about 20 to 60 % between 300 and 3000 g/cm² and by more for thinner targets.",
  "muography.opacity.atLeast": "at least {value} (95 % confidence; no track came through)",
  "muography.opacity.atMost":
    "at most {value} (95 % confidence; as many tracks as under the open sky)",
  "muography.opacity.inconsistent": "more tracks than under the open sky: the runs do not match",
  "muography.grid.axes":
    "Rows: X offset Δi. Columns: Y offset Δj. The centre is the telescope's axis.",
  "muography.grid.cell": "Δi {di}, Δj {dj}: {value}",
  "muography.grid.empty": "no data",
  "muography.feasibility": "Feasibility and exposure",
  "muography.feasibility.note":
    "How long a target must be observed for a given precision on transmission, with the planned geometry (two stations of 5 + 5 strips, 5 cm pitch, 50 cm apart; assumed). It takes the open sky as perfectly known, and the accidental rate counts muons only, without detector noise.",
  "muography.feasibility.opacity": "Target opacity (g/cm²)",
  "muography.feasibility.precision": "Precision on T (%)",
  "muography.feasibility.compute": "Compute",
  "muography.feasibility.skyRate": "Open-sky track rate",
  "muography.feasibility.targetRate": "Rate through the target",
  "muography.feasibility.median": "Median exposure per direction",
  "muography.feasibility.best": "Shortest exposure (best direction)",
  "muography.feasibility.accidentals": "Accidental rate",
  "muography.feasibility.exposure": "Exposure per direction (h)",
  "muography.unit.perHour": "{value} /h",
  "muography.unit.perSecond": "{value} /s",
  "muography.unit.hours": "{value} h",
} as const;

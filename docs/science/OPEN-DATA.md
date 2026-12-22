# Open cosmic-ray data beside MuonHub

Projects whose data a MuonHub station can be compared with, what they publish, under which terms,
and how to cite them (ledger B-M4-08, spec 0100 FR6). Read from each project's own pages on
2026-12-19; every fact links to where it was read. "Not found" means the page did not say, not
that there is no rule. Re-check the terms before publishing anything built on these data.

| Project | What is open | Access | Terms | Browser can fetch (CORS) |
|---|---|---|---|---|
| [NMDB](https://www.nmdb.eu/nest/) | Neutron-monitor counts (corrected, uncorrected, pressure), from ~1 min to yearly | NEST web form; scriptable HTTP `draw_graph.php?…&output=ascii` ([help](https://www.nmdb.eu/nest/help.php)) | Free for non-commercial use within each provider's restrictions ([statements](https://www.nmdb.eu/nest/statements.html)) | No — MuonHub reads the downloaded file |
| [HiSPARC](https://data.hisparc.nl/show/help/) | Scintillator air-shower stations: per-event pulse heights, integrals, MIPs, arrival times (ns); weather | TSV download and JSON API ([data access](https://docs.hisparc.nl/publicdb/data_access.html), [API](https://data.hisparc.nl/api/)) | CC BY-SA 4.0 (stated in the data-file header) | Yes (`*`) |
| [GMDN](https://cosray.shinshu-u.ac.jp/crest/DB/Public/main.php) | Multidirectional muon detectors, counts per hour, uncorrected and pressure-corrected | Yearly text files ([archive](https://cosray.shinshu-u.ac.jp/crest/DB/Public/Archives/GMDN.php), 2006–2018 listed) | Free use with conditions: send resulting papers to the collaboration; pass the conditions on with the data | No |
| [Pierre Auger scalers](https://opendata.auger.org/data.php) | Surface-detector scaler rates, 15-min averages, 2005–2020 (`rateCorr`, `rateUncorr`, `pressure`) | Zenodo zip ([file](https://zenodo.org/records/10488964/files/scalers.zip?download=1)) | CC BY-SA 4.0 ([opendata.auger.org](https://opendata.auger.org/)) | Zip: no; Zenodo API: yes |
| [LAGO](https://lagoproject.github.io/DMP/DMP/DMP.1.2/) | Water-Cherenkov detectors; L1 near real time, L2/L3 after a one-year embargo | B2FIND catalogue / PIDs; EGI DataHub for members | CC BY-NC-SA 4.0 (data management plan) | Not verified (no public endpoint found) |
| [QuarkNet e-Lab](https://quarknet.org/data-portfolio/activity/cosmic-ray-e-lab) | School detectors' shared "virtual data" | [e-Lab search](https://www.i2u2.org/elab/cosmic/data/search.jsp), behind a login | Not found | No |
| [EEE](https://eee.cref.it/) | MRPC muon telescopes in about 80 Italian schools | No public data portal found | Not found | — |

## Citations they ask for

- **NMDB:** "We acknowledge the NMDB database (www.nmdb.eu), founded under the European Union's
  FP7 programme (contract no. 213007) for providing data", and the individual stations' PIs
  ([statements](https://www.nmdb.eu/nest/statements.html)).
- **GMDN:** "GMDN collaboration, Global Muon Detector Network (GMDN) data,
  http://hdl.handle.net/10091/0002001448".
- **Pierre Auger:** "Pierre Auger Collaboration, Auger Open Data release 2024,
  DOI:10.5281/zenodo.10488964" (always-current DOI 10.5281/zenodo.4487612).
- **HiSPARC, LAGO:** the licence (CC BY-SA 4.0, CC BY-NC-SA 4.0); no citation text found beyond it.

## Which to compare with a station in Quito

Quito (≈ 2800 m) has a high geomagnetic vertical cutoff rigidity: **12.4 GV** for 0.20° S, 78.45° W in
2026, from trajectories traced in the internal field IGRF-14 on a quiet day
([`tools/analysis/cutoff.py`](../../tools/analysis/cutoff.py)). For 1980 the same calculation gives
12.92 GV for Huancayo and 8.6 GV for Mexico City; values around 12.95 and 8.5 to 8.7 are quoted for that
epoch, but the table they come from could not be opened to confirm them (DTIC refuses automatic
downloads). Cutoffs fall as the Earth's field weakens: Huancayo is 12.0 GV in 2026, so
cutoffs are compared at one epoch. For Forbush decreases and other modulation a similar cutoff matters
more than distance. Even so, a neutron monitor and a muon detector do not show the same amplitude, because
muons come from primaries of higher rigidity: compare the timing and the shape, not the size.

- **NMDB Huancayo (HUAN) and Chacaltaya (CHAC)** are the closest in cutoff: 12.0 and 11.5 GV in 2026 with
  the calculation above. The [NMDB help page](https://www.nmdb.eu/nest/help.php) lists 12.92 and 11.80 GV
  without saying the epoch. Mexico City (MXCO, 7.5 GV in 2026; 8.28 listed), which the
  backlog named as the closest analogue, is lower; it remains useful as a second, lower-cutoff
  reference.
- **GMDN São Martinho (Brazil)** is its only Latin American site and the only muon (not neutron)
  detector here with long public records; its cutoff was not on the pages read.
- **Pierre Auger (Argentina)** scalers are a long, open, pressure-documented low-energy record.
- **LAGO** lists sites in Bolivia, Mexico, Venezuela, Peru, Argentina and Antarctica, none in
  Ecuador ([sites](https://lagoproject.net/about/sites.html)).

## In MuonHub

- NMDB is read by `/app/external` from the downloaded ASCII file (spec 0100); its citation is shown
  beside the data.
- HiSPARC and the Zenodo API allow browser access and could get adapters like SWPC's; GMDN, Auger
  scalers and LAGO would be read from downloaded files. Not built for v6.0.0.
- NMDB, GMDN and LAGO restrict commercial use or attach conditions: MuonHub only displays these
  data to the person who loaded them and never republishes them.

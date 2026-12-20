/**
 * The external sources MuonHub reads (spec 0100 FR1). `browser` says whether a browser may fetch
 * the source directly (the server sends `Access-Control-Allow-Origin: *`, checked 2026-12-20);
 * the others are read from a file the person downloads from the source's own site, with the same
 * parser. Citations are the providers' own acknowledgement requests and are shown with the data.
 */
import { HOUR_MS, type SourceId } from "./types.js";

export interface SourceInfo {
  readonly id: SourceId;
  readonly name: string;
  readonly homepage: string;
  /** Where the person downloads the file when the browser cannot fetch it. */
  readonly downloadPage: string;
  readonly browser: boolean;
  readonly cadenceMs: number;
  readonly citation: string;
}

export const SOURCES: readonly SourceInfo[] = [
  {
    id: "swpcKp",
    name: "NOAA SWPC planetary K index (last 7 days)",
    homepage: "https://www.swpc.noaa.gov/products/planetary-k-index",
    downloadPage: "https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json",
    browser: true,
    cadenceMs: 3 * HOUR_MS,
    citation: "Planetary K index: NOAA Space Weather Prediction Center (public domain).",
  },
  {
    id: "donkiGst",
    name: "NASA DONKI geomagnetic storms",
    homepage: "https://ccmc.gsfc.nasa.gov/tools/DONKI/",
    downloadPage: "https://api.nasa.gov/",
    browser: true,
    cadenceMs: 3 * HOUR_MS,
    citation: "Space Weather Database Of Notifications, Knowledge, Information (DONKI), NASA CCMC.",
  },
  {
    id: "gfzKp",
    name: "GFZ Potsdam definitive Kp",
    homepage: "https://kp.gfz.de/",
    downloadPage: "https://kp.gfz.de/en/data",
    browser: false,
    cadenceMs: 3 * HOUR_MS,
    citation:
      "Matzka, J., Stolle, C., Yamazaki, Y., Bronkalla, O. and Morschhauser, A. (2021). The geomagnetic Kp index and derived indices of geomagnetic activity. Space Weather, 19, e2020SW002641. GFZ Data Services (CC BY 4.0).",
  },
  {
    id: "kyotoDst",
    name: "WDC Kyoto hourly Dst",
    homepage: "https://wdc.kugi.kyoto-u.ac.jp/dstdir/",
    downloadPage: "https://wdc.kugi.kyoto-u.ac.jp/dstdir/",
    browser: false,
    cadenceMs: HOUR_MS,
    citation:
      "Nose, M., Iyemori, T., Sugiura, M. and Kamei, T. (2015). Geomagnetic Dst index. World Data Center for Geomagnetism, Kyoto. doi:10.17593/14515-74000.",
  },
  {
    id: "nmdb",
    name: "NMDB neutron monitors (NEST)",
    homepage: "https://www.nmdb.eu/",
    downloadPage: "https://www.nmdb.eu/nest/",
    browser: false,
    cadenceMs: HOUR_MS,
    citation:
      "We acknowledge the NMDB database (www.nmdb.eu), founded under the European Union's FP7 programme (contract no. 213007), and the PIs of the individual neutron monitors.",
  },
];

export function sourceInfo(id: SourceId): SourceInfo {
  const s = SOURCES.find((x) => x.id === id);
  if (s === undefined) throw new RangeError(`unknown source ${id}`);
  return s;
}

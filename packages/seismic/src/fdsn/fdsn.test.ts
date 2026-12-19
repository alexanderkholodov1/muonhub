import { describe, expect, it } from "vitest";
import {
  IU_ANMO_00_BHZ_STATIONXML,
  GE_WLF_BHZ_STEIM1,
  IU_ANMO_00_BHZ_STEIM2,
} from "./fixtures/recorded.js";
import {
  MiniseedError,
  decodeMiniseed,
  decodeRecord,
  decodeSteim,
  mergeRecords,
  sampleRateFromFactors,
} from "./miniseed.js";
import {
  FDSN_ATTRIBUTION,
  buildDataselectUrl,
  buildStationUrl,
  fdsnTime,
  fetchMiniseedBytes,
} from "./query.js";
import { parseXml, readStationXml } from "./stationxml.js";

describe("miniSEED, recorded fixtures", () => {
  it("decodes Steim-2 records of IU.ANMO.00.BHZ with the Xn check", () => {
    const recs = decodeMiniseed(IU_ANMO_00_BHZ_STEIM2);
    expect(recs).toHaveLength(2);
    const r = recs[0];
    expect(r).toMatchObject({
      network: "IU",
      station: "ANMO",
      location: "00",
      channel: "BHZ",
      encoding: "steim2",
      recordLength: 512,
      sampleRateHz: 40,
      quality: "M",
    });
    expect(r?.samples).toHaveLength(118);
    expect(r?.samples.at(-1)).toBe(r?.reverseIntegrationConstant);
    // Record start 2024-01-01 (day 1) 00:00:00 plus the header's fractional part.
    expect(r?.startTs).toBeGreaterThanOrEqual(Date.UTC(2023, 11, 31, 23, 59, 50));
    expect(r?.startTs).toBeLessThan(Date.UTC(2024, 0, 1, 0, 0, 10));
    const traces = mergeRecords(recs);
    expect(traces).toHaveLength(1);
    expect(traces[0]?.id).toBe("IU.ANMO.00.BHZ");
    expect(traces[0]?.samples).toHaveLength(
      (recs[0]?.samples.length ?? 0) + (recs[1]?.samples.length ?? 0),
    );
  });

  it("decodes a Steim-1 record of GE.WLF..BHZ with the Xn check", () => {
    const [r] = decodeMiniseed(GE_WLF_BHZ_STEIM1);
    expect(r).toMatchObject({
      network: "GE",
      station: "WLF",
      location: "",
      channel: "BHZ",
      encoding: "steim1",
      sampleRateHz: 20,
      recordLength: 4096,
    });
    expect(r?.samples).toHaveLength(396);
    expect(r?.samples.at(-1)).toBe(r?.reverseIntegrationConstant);
    expect(r?.sequence).toBe("808052");
  });

  it("detects a corrupted Steim frame", () => {
    const bad = IU_ANMO_00_BHZ_STEIM2.slice(0, 512);
    bad[64 + 8 + 3] = (bad[64 + 8 + 3] as number) ^ 0x01; // flip a bit of Xn
    expect(() => decodeRecord(bad)).toThrow(/integrity/);
  });
});

/** Builds a synthetic 512-byte record (tests only). */
function record(o: {
  encoding: number;
  values: number[];
  little?: boolean;
  wordLittle?: boolean;
  correction?: number;
  applied?: boolean;
  b1001?: boolean;
  b1000?: boolean;
  quality?: string;
}): Uint8Array {
  const bytes = new Uint8Array(512);
  const v = new DataView(bytes.buffer);
  const le = o.little ?? false;
  const put = (s: string, at: number, len: number) => {
    for (let i = 0; i < len; i++) bytes[at + i] = s.padEnd(len, " ").charCodeAt(i);
  };
  put("000001", 0, 6);
  put(o.quality ?? "D", 6, 1);
  put("TEST", 8, 5);
  put("", 13, 2);
  put("HHZ", 15, 3);
  put("XX", 18, 2);
  v.setUint16(20, 2026, le);
  v.setUint16(22, 353, le); // 19 December
  bytes[24] = 12;
  bytes[25] = 30;
  bytes[26] = 15;
  v.setUint16(28, 2500, le); // 0.25 s
  v.setUint16(30, o.values.length, le);
  v.setInt16(32, 100, le);
  v.setInt16(34, 1, le);
  bytes[36] = o.applied === true ? 0x02 : 0;
  bytes[39] = (o.b1000 === false ? 0 : 1) + (o.b1001 === true ? 1 : 0);
  v.setInt32(40, o.correction ?? 0, le);
  v.setUint16(44, 64, le);
  v.setUint16(46, o.b1000 === false ? 0 : 48, le);
  if (o.b1000 !== false) {
    v.setUint16(48, 1000, le);
    v.setUint16(50, o.b1001 === true ? 56 : 0, le);
    bytes[52] = o.encoding;
    bytes[53] = o.wordLittle === true ? 0 : 1;
    bytes[54] = 9;
  }
  if (o.b1001 === true) {
    v.setUint16(56, 1001, le);
    v.setUint16(58, 0, le);
    bytes[60] = 90;
    v.setInt8(61, -50);
  }
  const wl = o.wordLittle === true;
  o.values.forEach((x, i) => {
    if (o.encoding === 1) v.setInt16(64 + 2 * i, x, wl);
    if (o.encoding === 3) v.setInt32(64 + 4 * i, x, wl);
    if (o.encoding === 4) v.setFloat32(64 + 4 * i, x, wl);
    if (o.encoding === 5) v.setFloat64(64 + 8 * i, x, wl);
  });
  return bytes;
}

describe("miniSEED, synthetic records (encoder written for the tests)", () => {
  const T = Date.UTC(2026, 11, 19, 12, 30, 15, 250);
  it.each([
    [1, [1, -2, 32767]],
    [3, [100000, -7, 0]],
    [4, [1.5, -0.25, 3]],
    [5, [Math.PI, -1e10, 0.1]],
  ])("decodes encoding %i in both byte orders", (encoding, values) => {
    for (const little of [false, true]) {
      const r = decodeRecord(record({ encoding, values, little, wordLittle: little }));
      expect(r.samples).toEqual(values);
      expect(r.startTs).toBe(T);
      expect(r.sampleRateHz).toBe(100);
      expect(r.location).toBe("");
    }
  });

  it("applies the time correction unless flagged as applied, and the 1001 microseconds", () => {
    expect(decodeRecord(record({ encoding: 3, values: [1], correction: 10000 })).startTs).toBe(
      T + 1000,
    );
    expect(
      decodeRecord(record({ encoding: 3, values: [1], correction: 10000, applied: true })).startTs,
    ).toBe(T);
    const r = decodeRecord(record({ encoding: 3, values: [1], b1001: true }));
    expect(r.startTs).toBeCloseTo(T - 0.05, 9);
    expect(r.timingQuality).toBe(90);
  });

  it("refuses what it does not support, with a reason", () => {
    expect(() => decodeRecord(record({ encoding: 3, values: [1], b1000: false }))).toThrow(
      /blockette 1000/,
    );
    expect(() => decodeRecord(record({ encoding: 0, values: [] }))).toThrow(/unsupported encoding/);
    expect(() => decodeRecord(record({ encoding: 3, values: [1], quality: "X" }))).toThrow(
      MiniseedError,
    );
    expect(() => decodeRecord(new Uint8Array(10))).toThrow(/truncated/);
    const tooMany = record({ encoding: 5, values: [1] });
    new DataView(tooMany.buffer).setUint16(30, 100);
    expect(() => decodeRecord(tooMany)).toThrow(/more samples/);
    const leap = record({ encoding: 3, values: [1] });
    leap[26] = 60;
    expect(() => decodeRecord(leap)).toThrow(/leap/);
    const badYear = record({ encoding: 3, values: [1] });
    new DataView(badYear.buffer).setUint16(20, 1);
    expect(() => decodeRecord(badYear)).toThrow(/start time/);
    const shortLength = record({ encoding: 3, values: [1] });
    shortLength[54] = 12;
    expect(() => decodeRecord(shortLength)).toThrow(/record length/);
  });

  it("computes sample rates from factor and multiplier", () => {
    expect(sampleRateFromFactors(100, 1)).toBe(100);
    expect(sampleRateFromFactors(1, -10)).toBe(0.1);
    expect(sampleRateFromFactors(-10, 1)).toBe(0.1);
    expect(sampleRateFromFactors(-10, -10)).toBe(0.01);
    expect(sampleRateFromFactors(0, 1)).toBe(0);
  });

  it("decodes Steim-2 sub-codes and rejects invalid ones", () => {
    const bytes = new Uint8Array(64);
    const v = new DataView(bytes.buffer);
    // words 3..: (nibble 3, dnib 0) five 6-bit; (3,1) six 5-bit; (3,2) seven 4-bit; (2,3) three 10-bit; (2,2) two 15-bit; (2,1) one 30-bit
    const nibbles = [0, 0, 0, 3, 3, 3, 2, 2, 2, 1];
    let control = 0;
    nibbles.forEach((n, w) => (control |= n << (30 - 2 * w)));
    v.setUint32(0, control >>> 0);
    const diffs = [
      0, 1, -1, 2, -2, 3, 1, -1, 2, -2, 3, -3, 1, -1, 2, -2, 3, -3, 4, 100, -100, 50, 1000, -1000,
      1, 2, 3, 4,
    ];
    const pack = (dnib: number, bits: number, vals: number[]) => {
      let w = dnib << 30;
      vals.forEach((x, i) => (w |= (x & ((1 << bits) - 1)) << (bits * (vals.length - 1 - i))));
      return w >>> 0;
    };
    v.setUint32(12, pack(0, 6, diffs.slice(0, 5)));
    v.setUint32(16, pack(1, 5, diffs.slice(5, 11)));
    v.setUint32(20, pack(2, 4, diffs.slice(11, 18)));
    v.setUint32(24, pack(3, 10, diffs.slice(18, 21)));
    v.setUint32(28, pack(2, 15, diffs.slice(21, 23)));
    v.setUint32(32, pack(1, 30, diffs.slice(23, 24)));
    v.setUint32(36, ((1 & 0xff) << 24) | ((2 & 0xff) << 16) | ((3 & 0xff) << 8) | (4 & 0xff));
    const count = 28;
    const x0 = 10;
    const expected = [x0];
    for (let i = 1; i < count; i++)
      expected.push((expected[i - 1] as number) + (diffs[i] as number));
    v.setInt32(4, x0);
    v.setInt32(8, expected[count - 1] as number);
    expect(decodeSteim(v, 0, 64, count, 2, false).samples).toEqual(expected);
    v.setUint32(12, pack(3, 6, [0, 0, 0, 0, 0]));
    expect(() => decodeSteim(v, 0, 64, count, 2, false)).toThrow(/sub-code/);
    expect(() => decodeSteim(v, 0, 10, count, 2, false)).toThrow(/no Steim frame/);
    expect(() => decodeSteim(v, 0, 64, 200, 1, false)).toThrow(/fewer/);
  });

  it("splits traces at gaps", () => {
    const a = decodeRecord(record({ encoding: 3, values: [1, 2] }));
    const b = { ...a, startTs: a.startTs + 20 };
    const c = { ...a, startTs: a.startTs + 1000 };
    const d = { ...a, channel: "HHN" };
    const traces = mergeRecords([c, b, a, d]);
    expect(traces.map((t) => [t.id, t.samples.length])).toEqual([
      ["XX.TEST..HHN", 2],
      ["XX.TEST..HHZ", 4],
      ["XX.TEST..HHZ", 2],
    ]);
  });
});

describe("StationXML", () => {
  it("reads the essentials of the recorded IU.ANMO document", () => {
    const [net] = readStationXml(IU_ANMO_00_BHZ_STATIONXML);
    expect(net?.code).toBe("IU");
    const sta = net?.stations[0];
    expect(sta).toMatchObject({ code: "ANMO", latitude: 34.94591 });
    expect(sta?.siteName).toContain("Albuquerque");
    const ch = sta?.channels[0];
    expect(ch).toMatchObject({
      code: "BHZ",
      locationCode: "00",
      sampleRateHz: 40,
      sensitivity: 1.98475e9,
      inputUnits: "m/s",
      outputUnits: "counts",
    });
    expect(ch?.dipDeg).toBe(-90);
  });

  it("parses entities, comments, CDATA and self-closing elements, and rejects broken XML", () => {
    const e = parseXml(
      `<?xml version="1.0"?><!-- c --><a x='1' y="&amp;&#65;&#x42;&bogus;"><b/><c><![CDATA[<raw>]]></c>t&lt;</a>`,
    );
    expect(e.attrs).toEqual({ x: "1", y: "&AB&bogus;" });
    expect(e.children.map((c) => c.name)).toEqual(["b", "c"]);
    expect(e.children[1]?.text).toBe("<raw>");
    expect(e.text).toBe("t<");
    expect(() => parseXml("<a><b></a>")).toThrow(SyntaxError);
    expect(() => parseXml("<a>")).toThrow(SyntaxError);
    expect(() => parseXml("")).toThrow(SyntaxError);
    expect(() => parseXml("<a><!-- x")).toThrow(SyntaxError);
    expect(() => parseXml("<a><![CDATA[x")).toThrow(SyntaxError);
    expect(() => parseXml("<?x")).toThrow(SyntaxError);
    expect(() => parseXml("<a></a")).toThrow(SyntaxError);
    expect(() => parseXml("<a")).toThrow(SyntaxError);
    expect(() => parseXml("< >")).toThrow(SyntaxError);
    expect(() => readStationXml("<other/>")).toThrow(/not an FDSN/);
  });
});

describe("FDSN queries", () => {
  const start = Date.UTC(2024, 0, 1);
  it("builds a dataselect URL", () => {
    expect(
      buildDataselectUrl("earthscope", {
        network: "IU",
        station: "ANMO",
        location: "00",
        channel: ["BHZ", "BH1"],
        startTs: start,
        endTs: start + 10_000,
      }),
    ).toBe(
      "https://service.earthscope.org/fdsnws/dataselect/1/query?net=IU&sta=ANMO&loc=00&cha=BHZ,BH1&starttime=2024-01-01T00:00:00.000&endtime=2024-01-01T00:00:10.000&format=miniseed&nodata=404",
    );
    expect(fdsnTime(start)).toBe("2024-01-01T00:00:00.000");
    expect(FDSN_ATTRIBUTION).toContain("DOI");
  });

  it("builds a station URL with a radial search", () => {
    expect(
      buildStationUrl("geofon", {
        network: "*",
        level: "station",
        around: { latitude: -0.2, longitude: -78.5, maxRadiusDeg: 5 },
        startTs: start,
        endTs: start + 1,
      }),
    ).toBe(
      "https://geofon.gfz.de/fdsnws/station/1/query?net=*&starttime=2024-01-01T00:00:00.000&endtime=2024-01-01T00:00:00.001&latitude=-0.2&longitude=-78.5&maxradius=5&level=station&format=xml&nodata=404",
    );
    expect(
      buildStationUrl("https://example.org", {
        station: "X",
        location: "--",
        channel: "HH?",
        level: "channel",
      }),
    ).toContain("loc=--");
  });

  it("validates codes, windows and bases", () => {
    const q = {
      network: "IU",
      station: "ANMO",
      location: "00",
      channel: "BHZ",
      startTs: start,
      endTs: start + 1000,
    };
    expect(() => buildDataselectUrl("earthscope", { ...q, endTs: start })).toThrow(RangeError);
    expect(() => buildDataselectUrl("earthscope", { ...q, endTs: start + 25 * 3_600_000 })).toThrow(
      /24 h/,
    );
    expect(() => buildDataselectUrl("earthscope", { ...q, station: "AN MO" })).toThrow(
      /invalid code/,
    );
    expect(() => buildDataselectUrl("earthscope", { ...q, channel: [] })).toThrow(/at least one/);
    expect(() => buildDataselectUrl("http://insecure", q)).toThrow(/https/);
    expect(() => buildStationUrl("http://insecure", { level: "network" })).toThrow(/https/);
    expect(() =>
      buildStationUrl("geofon", {
        level: "network",
        around: { latitude: 99, longitude: 0, maxRadiusDeg: 1 },
      }),
    ).toThrow(RangeError);
    expect(() => fdsnTime(Number.NaN)).toThrow(RangeError);
  });

  it("fetches through an injected fetch: no data is null, a failure is an error", async () => {
    const reply = (status: number) => async () => ({
      ok: status < 300,
      status,
      arrayBuffer: async () => new Uint8Array([1, 2]).buffer,
      text: async () => "",
    });
    expect(await fetchMiniseedBytes(reply(200), "u")).toEqual(new Uint8Array([1, 2]));
    expect(await fetchMiniseedBytes(reply(204), "u")).toBeNull();
    expect(await fetchMiniseedBytes(reply(404), "u")).toBeNull();
    await expect(fetchMiniseedBytes(reply(503), "u")).rejects.toThrow(/503/);
  });
});

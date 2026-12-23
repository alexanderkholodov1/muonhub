import { describe, expect, it } from "vitest";
import { plannedMuograph } from "@muonhub/muography";
import { parseConfig, telescopeGeometry } from "./config.js";

const source = { kind: "virtual" };
const telescope = {
  label: "usfq-muograph-assumed",
  nx: 5,
  ny: 5,
  pitchCm: 5,
  stripWidthCm: 5,
  stationZCm: [0, 50],
  pointing: { zenithDeg: 60, azimuthDeg: 90 },
};
const parse = (muography?: unknown) =>
  parseConfig({ source, ...(muography === undefined ? {} : { muography }) });

describe("the telescope in the configuration (spec 0096)", () => {
  it("is read as mounted, and nothing is assumed without it", () => {
    expect(telescopeGeometry(parse())).toBeNull();
    expect(telescopeGeometry(parse(telescope))).toEqual(
      plannedMuograph({ zenithDeg: 60, azimuthDeg: 90 }),
    );
  });

  it("a wrong one stops the agent at the start, with the reason", () => {
    const wrong = (over: object) => () => parse({ ...telescope, ...over });
    expect(wrong({ pointing: { zenithDeg: 60, azimuthDeg: 400 } })).toThrow(/azimuth/);
    expect(wrong({ stripWidthCm: 9 })).toThrow(/stripWidthCm/);
    expect(wrong({ channelMap: ["0x0", "0x0"] })).toThrow(/same strip/);
    expect(wrong({ channelMap: ["left"] })).toThrow(/not a channel assignment/);
  });
});

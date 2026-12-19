/**
 * Built-in device types (spec 0083 FR4). Column meanings come from docs/science/SERIAL-FORMATS.md;
 * every meaning or unit not yet confirmed on real hardware output is flagged `unverified`.
 */
import type { DeviceType } from "../device-type.js";
import { SEISMOMETER_GENERIC } from "./seismometer.js";

const CREATED = Date.UTC(2026, 9, 7);
const COSMICWATCH_GEOMETRY = {
  activeAreaCm2: 25,
  thicknessCm: 1,
  material: "plastic scintillator",
};
/** 0–200 mV in 2 mV bins (101 edges). */
const MV_EDGES_0_200 = Array.from({ length: 101 }, (_, i) => i * 2);

/** CosmicWatch v2 (classic): one 10-bit ADC, no pressure. */
export const COSMICWATCH_V2: DeviceType = {
  schemaVersion: 2,
  id: "cosmicwatch-v2",
  version: 1,
  name: "CosmicWatch v2",
  status: "builtin",
  channels: 1,
  transport: { baud: 9600, lineTerminator: "CRLF", encoding: "ascii" },
  parser: {
    kind: "columns",
    separator: "whitespace",
    headerPattern: "^[A-Za-z#]",
    fields: [
      { source: 0, quantity: "eventId", unit: "count" },
      { source: 1, quantity: "deviceTime", unit: "ms" },
      { source: 2, quantity: "adc", unit: "adc" },
      { source: 3, quantity: "amplitude", unit: "mV" },
      {
        source: 4,
        quantity: "deadTime",
        unit: "ms",
        unverified: true,
        note: "cumulative per the v2 documentation; to verify on a capture",
      },
      { source: 5, quantity: "temperature", unit: "degC" },
    ],
  },
  timeSource: { kind: "deviceMs", rolloverBits: 32 },
  counterSemantics: "eventId",
  deadTimeSemantics: { kind: "cumulative", unit: "ms", unverified: true },
  defaults: {
    saturation: { value: 180, unit: "mV" },
    geometry: COSMICWATCH_GEOMETRY,
    histogramEdges: MV_EDGES_0_200,
  },
  createdAt: CREATED,
};

/** CosmicWatch v3X (official column order): one 12-bit ADC, pressure, coincidence flag, IMU. */
export const COSMICWATCH_V3X: DeviceType = {
  schemaVersion: 2,
  id: "cosmicwatch-v3x",
  version: 1,
  name: "CosmicWatch v3X",
  status: "builtin",
  channels: 1,
  transport: { baud: 9600, lineTerminator: "CRLF", encoding: "ascii" },
  parser: {
    kind: "columns",
    separator: "whitespace",
    headerPattern: "^[A-Za-z#]",
    fields: [
      { source: 0, quantity: "eventId", unit: "count" },
      { source: 1, quantity: "deviceTime", unit: "s" },
      { source: 2, quantity: "coincidenceFlag", unit: "flag" },
      { source: 3, quantity: "adc", unit: "adc" },
      { source: 4, quantity: "amplitude", unit: "mV" },
      { source: 5, quantity: "deadTime", unit: "s" },
      { source: 6, quantity: "temperature", unit: "degC" },
      { source: 7, quantity: "pressure", unit: "Pa" },
      { source: 8, quantity: "ignored", unit: "none", note: "accelerometer x" },
      { source: 9, quantity: "ignored", unit: "none", note: "accelerometer y" },
      { source: 10, quantity: "ignored", unit: "none", note: "accelerometer z" },
      { source: 11, quantity: "ignored", unit: "none", note: "gyroscope x" },
      { source: 12, quantity: "ignored", unit: "none", note: "gyroscope y" },
      { source: 13, quantity: "ignored", unit: "none", note: "gyroscope z" },
    ],
  },
  timeSource: { kind: "deviceS" },
  counterSemantics: "eventId",
  deadTimeSemantics: { kind: "cumulative", unit: "s" },
  defaults: {
    saturation: { value: 180, unit: "mV" },
    geometry: COSMICWATCH_GEOMETRY,
    histogramEdges: MV_EDGES_0_200,
  },
  createdAt: CREATED,
};

/**
 * MuNRa firmware (USFQ, CosmicWatch v3X-derived, custom column order):
 * `Event TimeStamp[ms] ADC1 ADC2 SiPM[mV] Pressure[Pa] Temp[C] DeadTime[us] Coincident COSMIC`.
 * Dead time (usbmon capture of the laboratory detector, 2026-12-07, 302 events, 119 s): column 7 is
 * a per-event value in µs, the blind time before that event (it never exceeds the time since the
 * previous event); mean ≈ 36 ms (40 % below 10 ms, 45 % from 10 to 60 ms, 15 % above, up to 157 ms),
 * 9.2 % of the time in total; v5 reads it the same way. Whether it covers all of the firmware's
 * blind time is not verified (needs the firmware source or a pulser test). Version 2: version 1
 * assumed a cumulative counter. The SiPM unit and the meaning of ADC2 are still unverified.
 */
export const MUNRA: DeviceType = {
  schemaVersion: 2,
  id: "munra",
  version: 2,
  name: "CosmicWatch (MuNRa firmware)",
  status: "builtin",
  channels: 1,
  transport: { baud: 9600, lineTerminator: "CRLF", encoding: "ascii" },
  parser: {
    kind: "columns",
    separator: "whitespace",
    headerPattern: "^[A-Za-z#]",
    recordMarker: "COSMIC",
    fields: [
      { source: 0, quantity: "eventId", unit: "count" },
      { source: 1, quantity: "deviceTime", unit: "ms" },
      { source: 2, quantity: "adc", unit: "adc", channel: 0 },
      {
        source: 3,
        quantity: "ignored",
        unit: "adc",
        unverified: true,
        note: "ADC2: 12-bit value (saturates at 4095: 7 of 302 events on the 2026-12-07 capture), minimum 201 suggests an offset; correlates with SiPM r = 0.66 (ADC1: 0.98); meaning unverified",
      },
      {
        source: 4,
        quantity: "amplitude",
        unit: "mV",
        unverified: true,
        note: "0.3 to 15.4 on the 2026-12-07 capture; consistent with being derived from ADC1 (r = 0.98, CosmicWatch calibration is non-linear); a maximum of 15.4 rules out V; the header and v5 say mV, unverified",
      },
      { source: 5, quantity: "pressure", unit: "Pa" },
      { source: 6, quantity: "temperature", unit: "degC" },
      {
        source: 7,
        quantity: "deadTime",
        unit: "us",
        note: "per-event dead time (µs), the blind time before this event; per-event reading verified on a 119 s capture",
      },
      { source: 8, quantity: "coincidenceFlag", unit: "flag" },
    ],
  },
  timeSource: { kind: "deviceMs", rolloverBits: 32 },
  counterSemantics: "eventId",
  deadTimeSemantics: { kind: "perEvent", unit: "us" },
  defaults: {
    geometry: COSMICWATCH_GEOMETRY,
  },
  createdAt: CREATED,
};

export const BUILTIN_DEVICE_TYPES: readonly DeviceType[] = [
  COSMICWATCH_V2,
  COSMICWATCH_V3X,
  MUNRA,
  SEISMOMETER_GENERIC,
];

/**
 * Muograph, ASSUMED format (spec 0096 FR14): the USFQ muograph's real output is not yet identified
 * (D9). Assumed: one line per hit, `<deviceTimeUs> <channel> <adc>`, a free-running 32-bit
 * microsecond device clock (Arduino `micros()`-like), channels 0–19 = station 0 X 0–4, Y 0–4,
 * station 1 X 0–4, Y 0–4. Every field is `unverified`. Not part of `BUILTIN_DEVICE_TYPES` (the
 * catalogue the CosmicWatch agent offers) until the format is confirmed; the agent routes it to
 * the muography pipeline because a field maps to `channel`.
 */
export const MUOGRAPH_ASSUMED: DeviceType = {
  schemaVersion: 2,
  id: "muograph-assumed",
  version: 1,
  name: "Muograph (assumed format, unverified)",
  status: "builtin",
  channels: 20,
  transport: { baud: 115200, lineTerminator: "LF", encoding: "ascii" },
  parser: {
    kind: "columns",
    separator: "whitespace",
    headerPattern: "^[A-Za-z#]",
    fields: [
      {
        source: 0,
        quantity: "deviceTime",
        unit: "us",
        unverified: true,
        note: "assumed 32-bit µs clock",
      },
      {
        source: 1,
        quantity: "channel",
        unit: "none",
        unverified: true,
        note: "assumed channel map",
      },
      { source: 2, quantity: "amplitude", unit: "adc", unverified: true },
    ],
  },
  timeSource: { kind: "deviceUs", rolloverBits: 32 },
  counterSemantics: "linePerEvent",
  deadTimeSemantics: { kind: "none" },
  defaults: {},
  createdAt: CREATED,
};

/** True when a device type produces multichannel hits (a field maps to `channel`). */
export function isMultichannelHitType(t: DeviceType): boolean {
  return t.parser.fields.some((f) => f.quantity === "channel");
}

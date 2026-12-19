/**
 * Built-in sampled device type for the laboratory's seismic sensor (spec 0097 FR1; B-SE-01).
 *
 * UNVERIFIED: the sensor's real output is unknown (plan D9). This type declares an ASSUMED format
 * — `<deviceMs> <z> <n> <e>`, whitespace-separated integer counts at 100 samples/s, CRLF, 115 200
 * baud, `#` comment lines — which the virtual seismometer produces. Identification from a capture
 * replaces it with a verified version.
 */
import type { DeviceType } from "../device-type.js";

export const SEISMOMETER_GENERIC: DeviceType = {
  schemaVersion: 2,
  id: "seismometer-generic",
  version: 1,
  name: "Seismic sensor (assumed format, unverified)",
  status: "builtin",
  channels: 3,
  transport: { baud: 115_200, lineTerminator: "CRLF", encoding: "ascii" },
  parser: {
    kind: "columns",
    separator: "whitespace",
    headerPattern: "^[A-Za-z#]",
    fields: [
      {
        source: 0,
        quantity: "deviceTime",
        unit: "ms",
        unverified: true,
        note: "assumed millisecond counter",
      },
      {
        source: 1,
        quantity: "sample",
        unit: "count",
        channel: 0,
        unverified: true,
        note: "assumed vertical (Z)",
      },
      {
        source: 2,
        quantity: "sample",
        unit: "count",
        channel: 1,
        unverified: true,
        note: "assumed north (N)",
      },
      {
        source: 3,
        quantity: "sample",
        unit: "count",
        channel: 2,
        unverified: true,
        note: "assumed east (E)",
      },
    ],
  },
  timeSource: { kind: "deviceMs", rolloverBits: 32 },
  // Not used for sampled types: every line is one frame of samples, never an event.
  counterSemantics: "linePerEvent",
  deadTimeSemantics: { kind: "none" },
  sampling: { rateHz: 100, components: ["Z", "N", "E"], unit: "count", unverified: true },
  defaults: {},
  createdAt: Date.UTC(2026, 11, 19),
};

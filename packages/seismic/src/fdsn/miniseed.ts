/**
 * A minimal miniSEED 2 reader (SEED 2.4 manual, chapter 8 and appendix B) for public FDSN data
 * (spec 0097 FR9; B-SE-06).
 *
 * Supported: the 48-byte fixed header (either byte order), blockette 1000 (encoding, word order,
 * record length — required), blockette 1001 (microseconds, timing quality), the time correction
 * (added unless the header says it was applied), and the encodings int16 (1), int32 (3),
 * float32 (4), float64 (5), Steim-1 (10) and Steim-2 (11). Every Steim record is checked: the last
 * decoded sample must equal the frame's reverse integration constant Xn.
 *
 * Not supported (an error names the reason): miniSEED 3, records without blockette 1000, ASCII,
 * GEOSCOPE, CDSN, SRO, DWWSSN and other legacy encodings, leap seconds in BTIME (second 60).
 */

export const ENCODINGS = {
  1: "int16",
  3: "int32",
  4: "float32",
  5: "float64",
  10: "steim1",
  11: "steim2",
} as const;

export type MiniseedEncoding = (typeof ENCODINGS)[keyof typeof ENCODINGS];

export interface MiniseedRecord {
  readonly sequence: string;
  readonly quality: string;
  readonly network: string;
  readonly station: string;
  readonly location: string;
  readonly channel: string;
  /** Start time of the first sample, epoch ms (sub-millisecond as a fraction). */
  readonly startTs: number;
  readonly sampleRateHz: number;
  readonly samples: number[];
  readonly encoding: MiniseedEncoding;
  readonly recordLength: number;
  readonly timingQuality?: number;
  /** For Steim encodings: Xn from the first frame, equal to the last sample (checked). */
  readonly reverseIntegrationConstant?: number;
}

export class MiniseedError extends Error {
  override readonly name = "MiniseedError";
}

/** Sample rate from the header factor and multiplier (SEED 2.4, fixed header field 10/11). */
export function sampleRateFromFactors(factor: number, multiplier: number): number {
  if (factor === 0 || multiplier === 0) return 0;
  if (factor > 0 && multiplier > 0) return factor * multiplier;
  if (factor > 0 && multiplier < 0) return -factor / multiplier;
  if (factor < 0 && multiplier > 0) return -multiplier / factor;
  return 1 / (factor * multiplier);
}

function ascii(bytes: Uint8Array, from: number, length: number): string {
  let s = "";
  for (let i = from; i < from + length; i++) s += String.fromCharCode(bytes[i] as number);
  return s.trim();
}

function signExtend(value: number, bits: number): number {
  const shift = 32 - bits;
  return (value << shift) >> shift;
}

/** Decodes Steim-1 or Steim-2 frames; returns the samples and Xn. */
export function decodeSteim(
  view: DataView,
  offset: number,
  length: number,
  count: number,
  level: 1 | 2,
  littleEndian: boolean,
): { samples: number[]; xn: number } {
  const frames = Math.floor(length / 64);
  if (frames < 1) throw new MiniseedError("no Steim frame in the data section");
  const diffs: number[] = [];
  let x0 = 0;
  let xn = 0;
  for (let f = 0; f < frames && diffs.length < count; f++) {
    const base = offset + f * 64;
    const control = view.getUint32(base, littleEndian);
    for (let w = 1; w < 16; w++) {
      const nibble = (control >>> (30 - 2 * w)) & 3;
      const word = view.getUint32(base + w * 4, littleEndian);
      if (f === 0 && w === 1) {
        x0 = word | 0;
        continue;
      }
      if (f === 0 && w === 2) {
        xn = word | 0;
        continue;
      }
      if (nibble === 0) continue;
      if (nibble === 1) {
        for (let b = 0; b < 4; b++) diffs.push(signExtend((word >>> (24 - 8 * b)) & 0xff, 8));
      } else if (level === 1) {
        if (nibble === 2) {
          diffs.push(signExtend((word >>> 16) & 0xffff, 16), signExtend(word & 0xffff, 16));
        } else {
          diffs.push(word | 0);
        }
      } else {
        const dnib = word >>> 30;
        const unpack = (n: number, bits: number) => {
          for (let i = 0; i < n; i++) {
            diffs.push(signExtend((word >>> (bits * (n - 1 - i))) & ((1 << bits) - 1), bits));
          }
        };
        if (nibble === 2) {
          if (dnib === 1) unpack(1, 30);
          else if (dnib === 2) unpack(2, 15);
          else if (dnib === 3) unpack(3, 10);
          else throw new MiniseedError("invalid Steim-2 sub-code");
        } else {
          if (dnib === 0) unpack(5, 6);
          else if (dnib === 1) unpack(6, 5);
          else if (dnib === 2) unpack(7, 4);
          else throw new MiniseedError("invalid Steim-2 sub-code");
        }
      }
    }
  }
  if (diffs.length < count) throw new MiniseedError("fewer Steim differences than samples");
  if (count === 0) return { samples: [], xn };
  // The first difference refers to the previous record's last sample: X0 replaces it.
  const samples = new Array<number>(count);
  samples[0] = x0;
  for (let i = 1; i < count; i++) samples[i] = (samples[i - 1] as number) + (diffs[i] as number);
  if (samples[count - 1] !== xn) {
    throw new MiniseedError(
      `Steim integrity check failed: last sample ${samples[count - 1]} ≠ Xn ${xn}`,
    );
  }
  return { samples, xn };
}

function headerIsBigEndian(view: DataView, at: number): boolean {
  const year = view.getUint16(at + 20, false);
  const day = view.getUint16(at + 22, false);
  return year >= 1900 && year <= 2100 && day >= 1 && day <= 366;
}

/** Decodes one record starting at `at`. */
export function decodeRecord(bytes: Uint8Array, at = 0): MiniseedRecord {
  if (bytes.length - at < 64) throw new MiniseedError("truncated record");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const quality = String.fromCharCode(bytes[at + 6] as number);
  if (!"DRQM".includes(quality)) {
    throw new MiniseedError("not a miniSEED 2 data record (quality indicator)");
  }
  const le = !headerIsBigEndian(view, at);
  const year = view.getUint16(at + 20, le);
  const day = view.getUint16(at + 22, le);
  if (year < 1900 || year > 2100 || day < 1 || day > 366) {
    throw new MiniseedError("unreadable record start time");
  }
  const hour = bytes[at + 24] as number;
  const minute = bytes[at + 25] as number;
  const second = bytes[at + 26] as number;
  if (second > 59) throw new MiniseedError("leap-second BTIME is not supported");
  const fract = view.getUint16(at + 28, le);
  const count = view.getUint16(at + 30, le);
  const rate = sampleRateFromFactors(view.getInt16(at + 32, le), view.getInt16(at + 34, le));
  const activity = bytes[at + 36] as number;
  const blockettes = bytes[at + 39] as number;
  const correction = view.getInt32(at + 40, le);
  const dataOffset = view.getUint16(at + 44, le);
  let next = view.getUint16(at + 46, le);

  let encodingCode: number | null = null;
  let wordOrderLittle = false;
  let recordLength = 0;
  let microseconds = 0;
  let timingQuality: number | undefined;
  for (let i = 0; i < blockettes && next !== 0; i++) {
    if (next + 4 > bytes.length - at) throw new MiniseedError("blockette outside the record");
    const type = view.getUint16(at + next, le);
    const following = view.getUint16(at + next + 2, le);
    if (type === 1000) {
      encodingCode = bytes[at + next + 4] as number;
      wordOrderLittle = bytes[at + next + 5] === 0;
      recordLength = 2 ** (bytes[at + next + 6] as number);
    } else if (type === 1001) {
      timingQuality = bytes[at + next + 4] as number;
      microseconds = view.getInt8(at + next + 5);
    }
    next = following;
  }
  if (encodingCode === null)
    throw new MiniseedError("records without blockette 1000 are not supported");
  const encoding = ENCODINGS[encodingCode as keyof typeof ENCODINGS] as
    MiniseedEncoding | undefined;
  if (encoding === undefined) throw new MiniseedError(`unsupported encoding ${encodingCode}`);
  if (recordLength < 128 || at + recordLength > bytes.length) {
    throw new MiniseedError("record length exceeds the data");
  }

  let startTs =
    Date.UTC(year, 0, 1, hour, minute, second) +
    (day - 1) * 86_400_000 +
    fract / 10 +
    microseconds / 1000;
  if ((activity & 0x02) === 0) startTs += correction / 10;

  const dataLength = recordLength - dataOffset;
  const offset = at + dataOffset;
  let samples: number[] = [];
  let xn: number | undefined;
  if (encoding === "steim1" || encoding === "steim2") {
    const r = decodeSteim(
      view,
      offset,
      dataLength,
      count,
      encoding === "steim1" ? 1 : 2,
      wordOrderLittle,
    );
    samples = r.samples;
    xn = r.xn;
  } else {
    const size = { int16: 2, int32: 4, float32: 4, float64: 8 }[encoding];
    if (count * size > dataLength)
      throw new MiniseedError("more samples than the data section holds");
    for (let i = 0; i < count; i++) {
      const p = offset + i * size;
      samples.push(
        encoding === "int16"
          ? view.getInt16(p, wordOrderLittle)
          : encoding === "int32"
            ? view.getInt32(p, wordOrderLittle)
            : encoding === "float32"
              ? view.getFloat32(p, wordOrderLittle)
              : view.getFloat64(p, wordOrderLittle),
      );
    }
  }
  const base: MiniseedRecord = {
    sequence: ascii(bytes, at, 6),
    quality,
    station: ascii(bytes, at + 8, 5),
    location: ascii(bytes, at + 13, 2),
    channel: ascii(bytes, at + 15, 3),
    network: ascii(bytes, at + 18, 2),
    startTs,
    sampleRateHz: rate,
    samples,
    encoding,
    recordLength,
  };
  return {
    ...base,
    ...(timingQuality === undefined ? {} : { timingQuality }),
    ...(xn === undefined ? {} : { reverseIntegrationConstant: xn }),
  };
}

/** Decodes every record of a miniSEED 2 stream (records of any supported length, back to back). */
export function decodeMiniseed(bytes: Uint8Array): MiniseedRecord[] {
  const out: MiniseedRecord[] = [];
  let at = 0;
  while (at < bytes.length) {
    const r = decodeRecord(bytes, at);
    out.push(r);
    at += r.recordLength;
  }
  return out;
}

export interface Trace {
  readonly id: string;
  readonly startTs: number;
  readonly sampleRateHz: number;
  readonly samples: number[];
}

/**
 * Joins records into contiguous traces per NET.STA.LOC.CHA: a record continues a trace when it
 * starts within half a sample period of where the trace ends; otherwise a new trace starts (a gap
 * or an overlap is never filled).
 */
export function mergeRecords(records: readonly MiniseedRecord[]): Trace[] {
  const sorted = [...records].sort((a, b) => a.startTs - b.startTs);
  const open = new Map<string, { startTs: number; sampleRateHz: number; samples: number[] }>();
  const done: Trace[] = [];
  for (const r of sorted) {
    const id = `${r.network}.${r.station}.${r.location}.${r.channel}`;
    const t = open.get(id);
    if (r.samples.length === 0) continue;
    if (t !== undefined && r.sampleRateHz > 0 && t.sampleRateHz === r.sampleRateHz) {
      const end = t.startTs + (t.samples.length * 1000) / t.sampleRateHz;
      if (Math.abs(r.startTs - end) <= 500 / r.sampleRateHz) {
        t.samples.push(...r.samples);
        continue;
      }
    }
    if (t !== undefined) done.push({ id, ...t });
    open.set(id, { startTs: r.startTs, sampleRateHz: r.sampleRateHz, samples: [...r.samples] });
  }
  for (const [id, t] of open) done.push({ id, ...t });
  return done.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : a.startTs - b.startTs));
}

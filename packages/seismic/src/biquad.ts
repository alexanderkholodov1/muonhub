/**
 * Second-order IIR sections (biquads) from the RBJ Audio EQ Cookbook (R. Bristow-Johnson), designed
 * by the bilinear transform with frequency prewarping. With Q = 1/√2 each section is a 2nd-order
 * Butterworth response. Coefficients are normalized by a0.
 */

export interface BiquadCoefficients {
  readonly b0: number;
  readonly b1: number;
  readonly b2: number;
  readonly a1: number;
  readonly a2: number;
}

export const BUTTERWORTH_Q = Math.SQRT1_2;

function check(cutoffHz: number, rateHz: number): void {
  if (!(rateHz > 0) || !(cutoffHz > 0) || cutoffHz >= rateHz / 2) {
    throw new RangeError("the cutoff must lie between 0 and the Nyquist frequency");
  }
}

export function lowPass(cutoffHz: number, rateHz: number, q = BUTTERWORTH_Q): BiquadCoefficients {
  check(cutoffHz, rateHz);
  const w0 = (2 * Math.PI * cutoffHz) / rateHz;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  return {
    b0: (1 - cos) / 2 / a0,
    b1: (1 - cos) / a0,
    b2: (1 - cos) / 2 / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha) / a0,
  };
}

export function highPass(cutoffHz: number, rateHz: number, q = BUTTERWORTH_Q): BiquadCoefficients {
  check(cutoffHz, rateHz);
  const w0 = (2 * Math.PI * cutoffHz) / rateHz;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  return {
    b0: (1 + cos) / 2 / a0,
    b1: -(1 + cos) / a0,
    b2: (1 + cos) / 2 / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha) / a0,
  };
}

/** Magnitude of the frequency response of a cascade of sections at `freqHz`. */
export function cascadeGain(
  sections: readonly BiquadCoefficients[],
  freqHz: number,
  rateHz: number,
): number {
  const w = (2 * Math.PI * freqHz) / rateHz;
  let gain = 1;
  for (const s of sections) {
    // H(e^{jw}) = (b0 + b1 e^{-jw} + b2 e^{-2jw}) / (1 + a1 e^{-jw} + a2 e^{-2jw})
    const nr = s.b0 + s.b1 * Math.cos(w) + s.b2 * Math.cos(2 * w);
    const ni = -s.b1 * Math.sin(w) - s.b2 * Math.sin(2 * w);
    const dr = 1 + s.a1 * Math.cos(w) + s.a2 * Math.cos(2 * w);
    const di = -s.a1 * Math.sin(w) - s.a2 * Math.sin(2 * w);
    gain *= Math.hypot(nr, ni) / Math.hypot(dr, di);
  }
  return gain;
}

/** A cascade of biquads with its own state (transposed direct form II). */
export class BiquadCascade {
  private readonly z1: Float64Array;
  private readonly z2: Float64Array;

  constructor(private readonly sections: readonly BiquadCoefficients[]) {
    this.z1 = new Float64Array(sections.length);
    this.z2 = new Float64Array(sections.length);
  }

  reset(): void {
    this.z1.fill(0);
    this.z2.fill(0);
  }

  step(x: number): number {
    let v = x;
    for (let i = 0; i < this.sections.length; i++) {
      const s = this.sections[i] as BiquadCoefficients;
      const y = s.b0 * v + (this.z1[i] as number);
      this.z1[i] = s.b1 * v - s.a1 * y + (this.z2[i] as number);
      this.z2[i] = s.b2 * v - s.a2 * y;
      v = y;
    }
    return v;
  }
}

/** The recipe's band-pass: high-pass at `lowHz` then low-pass at `highHz`. */
export function bandPassSections(
  lowHz: number,
  highHz: number,
  rateHz: number,
): BiquadCoefficients[] {
  if (!(lowHz < highHz)) throw new RangeError("lowHz must be below highHz");
  return [highPass(lowHz, rateHz), lowPass(highHz, rateHz)];
}

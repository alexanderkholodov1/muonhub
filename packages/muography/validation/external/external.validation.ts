/**
 * The flux model and the range table against EcoMug and PUMAS (spec 0114). Reads the outputs those tools
 * printed, compares them with the bounds committed before the first run, and writes `REPORT.md`. The
 * comparisons in `NOT_MET` did not meet their bound: the report says so, and the test fails if that list
 * stops being exactly what is found.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import {
  csdaRange,
  differentialIntensity,
  integralIntensity,
  minimumMomentum,
  momentumFromKinetic,
  SEA_LEVEL,
} from "../../src/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const text = (name: string): string => readFileSync(join(here, name), "utf8");
type ByKey = Record<string, number>;
const boundsText = text("bounds.json");
const { setup, bounds: B } = JSON.parse(boundsText) as {
  setup: { zenithBinsDeg: Record<string, [number, number]> };
  bounds: {
    range: { maxRelativeDifference: number };
    straggling: { maxRelativeDifference: ByKey };
    zenith: { maxRelativeDifference: ByKey };
    spectrum: { maxRelativeDifference: ByKey };
    rate: { maxRelativeDifference: number };
    transmission: { zenithDeg: string[]; maxRelativeDifference: ByKey };
  };
};
/** Rows of numbers of a CSV; `#` lines and the header are left out. */
const rows = (name: string): number[][] =>
  text(name)
    .split(/\r?\n/)
    .filter((l) => /^\d/.test(l))
    .map((l) => l.split(",").map(Number));
const RAD = Math.PI / 180;

/** Found on the first run (2026-12-23): the two fluxes disagree. See `docs/science/MUOGRAPHY.md`. */
const NOT_MET = [
  "Rate above 1 GeV/c on a horizontal plane",
  ...["0", "30"].flatMap((z) =>
    [300, 1000, 3000].map((x) => `Transmission of ${x} g/cm² at ${z}°`),
  ),
  "Transmission of 1000 g/cm² at 60°",
  "Transmission of 3000 g/cm² at 60°",
  "Transmission of 1000 g/cm² at 75°",
];

interface Check {
  what: string;
  tool: string;
  model: string;
  difference: number;
  bound: number;
}
const checks: Check[] = [];
const add = (what: string, tool: number, model: number, bound: number, unit = ""): void => {
  const f = (v: number): string => `${v.toPrecision(4)}${unit}`;
  checks.push({ what, tool: f(tool), model: f(model), difference: tool / model - 1, bound });
};

it("compares the range, the straggling and the flux with the declared bounds", () => {
  for (const [t, range] of rows("pumas-range.csv") as [number, number][])
    add(
      `Range at ${t} GeV`,
      range,
      csdaRange(momentumFromKinetic(t)),
      B.range.maxRelativeDifference,
      " g/cm²",
    );

  const survival = rows("pumas-survival.csv") as [number, number, number, number][];
  for (const [x, bound] of Object.entries(B.straggling.maxRelativeDifference)) {
    const curve = survival
      .filter((r) => r[0] === Number(x))
      .map((r) => ({ lp: Math.log(momentumFromKinetic(r[1])), s: r[3] / r[2] }));
    const last = curve[curve.length - 1]!;
    const chance = (lp: number): number => {
      if (lp <= curve[0]!.lp) return curve[0]!.s;
      if (lp >= last.lp) return last.s;
      const i = curve.findIndex((c) => c.lp >= lp);
      const [a, b] = [curve[i - 1]!, curve[i]!];
      return a.s + ((b.s - a.s) * (lp - a.lp)) / (b.lp - a.lp);
    };
    for (const zenith of [0, 60, 75]) {
      const c = Math.cos(zenith * RAD);
      const [from, to] = [curve[0]!.lp, Math.log(1e5)];
      const n = 4000;
      const h = (to - from) / n;
      let through = 0;
      for (let i = 0; i < n; i++) {
        const lp = from + (i + 0.5) * h;
        const p = Math.exp(lp);
        through += chance(lp) * differentialIntensity(p, c, SEA_LEVEL) * p * h;
      }
      const threshold = integralIntensity(minimumMomentum(Number(x)), c, SEA_LEVEL);
      add(`Flux through ${x} g/cm² at ${zenith}°, random / mean losses`, through, threshold, bound);
    }
  }

  // EcoMug: counts per momentum bin (40 per decade from 0.01 GeV/c) in each zenith range.
  const eco = rows("ecomug-spectrum.csv") as [number, number, number][];
  const above: Record<string, number[]> = {};
  for (const [z, [from, to]] of Object.entries(setup.zenithBinsDeg)) {
    const h = new Array<number>(200).fill(0);
    for (const [p, deg, n] of eco) if (deg >= from && deg < to) h[p]! += n;
    for (let i = 198; i >= 0; i--) h[i]! += h[i + 1]!;
    above[z] = h;
  }
  const lgBin = (p: number): number => (Math.log10(p) + 2) * 40;
  const ecoAbove = (z: string, p: number): number => {
    const x = lgBin(p);
    const i = Math.floor(x + 1e-9);
    const h = above[z]!;
    return h[i]! * Math.pow(h[i + 1]! / h[i]!, Math.max(0, x - i));
  };
  /** The model on a horizontal plane over a zenith range (rate per area, up to a constant 2π). */
  const modelAbove = (from: number, to: number, p: number): number => {
    const n = 20;
    let s = 0;
    for (let i = 0; i < n; i++) {
      const th = (from + ((i + 0.5) * (to - from)) / n) * RAD;
      s +=
        integralIntensity(p, Math.cos(th), SEA_LEVEL, 400) *
        Math.cos(th) *
        Math.sin(th) *
        (((to - from) * RAD) / n);
    }
    return s;
  };
  const inBin = (z: string, p: number): number => modelAbove(...setup.zenithBinsDeg[z]!, p);

  for (const [z, bound] of Object.entries(B.zenith.maxRelativeDifference))
    add(
      `Muons above 1 GeV/c at ${z}° over those at 0°`,
      ecoAbove(z, 1) / ecoAbove("0", 1),
      inBin(z, 1) / inBin("0", 1),
      bound,
    );
  for (const [key, bound] of Object.entries(B.spectrum.maxRelativeDifference)) {
    const p = 10 ** (Math.round(Math.log10(Number(key)) * 2) / 2);
    add(
      `Share above ${key} GeV/c of those above 1 GeV/c, 0°`,
      ecoAbove("0", p) / ecoAbove("0", 1),
      inBin("0", p) / inBin("0", 1),
      bound,
    );
  }
  const total = eco.reduce((s, r) => s + r[2], 0);
  const over1 = eco.filter((r) => r[0] >= 80).reduce((s, r) => s + r[2], 0);
  const rate = Number(/# rate ([\d.]+)/.exec(text("ecomug-spectrum.csv"))![1]);
  add(
    "Rate above 1 GeV/c on a horizontal plane",
    (rate * over1) / total,
    modelAbove(0, 90, 1) * 2 * Math.PI * 1e4,
    B.rate.maxRelativeDifference,
    " Hz/m²",
  );
  for (const z of B.transmission.zenithDeg)
    for (const [x, bound] of Object.entries(B.transmission.maxRelativeDifference)) {
      const [open, through] = [minimumMomentum(10), minimumMomentum(Number(x) + 10)];
      add(
        `Transmission of ${x} g/cm² at ${z}°`,
        ecoAbove(z, through) / ecoAbove(z, open),
        inBin(z, through) / inBin(z, open),
        bound,
      );
    }

  // What the disagreement means: the opacity the model gives to a transmission made with EcoMug's flux.
  // Added after the first run, so it has no declared bound.
  const OPACITIES = [100, 200, 300, 600, 1000, 3000];
  const cases = ["0", "60", "75"].flatMap((z) => [10, 100, 500].map((det) => [z, det] as const));
  const bias = cases.map(([z, det]) => {
    const cells = OPACITIES.map((x) => {
      const t = ecoAbove(z, minimumMomentum(x + det)) / ecoAbove(z, minimumMomentum(det));
      const open = inBin(z, minimumMomentum(det));
      let [lo, hi] = [0, 20_000];
      for (let i = 0; i < 25; i++) {
        const mid = (lo + hi) / 2;
        if (inBin(z, minimumMomentum(mid + det)) / open > t) lo = mid;
        else hi = mid;
      }
      return `+${Math.round(100 * (lo / x - 1))} %`;
    });
    return `| ${z}° | ${det} | ${cells.join(" | ")} |`;
  });

  const pct = (v: number): string => `${(100 * v).toFixed(1)} %`;
  const missed = checks.filter((c) => Math.abs(c.difference) > c.bound);
  const table = checks.map((c) => {
    const met = Math.abs(c.difference) <= c.bound;
    return `| ${c.what} | ${c.tool} | ${c.model} | ${c.difference > 0 ? "+" : ""}${pct(c.difference)} | ${pct(c.bound)} | ${met ? "met" : "**not met**"} |`;
  });
  writeFileSync(
    join(here, "REPORT.md"),
    [
      "# The flux model and the range table against EcoMug and PUMAS (spec 0114)",
      "",
      "Written by `pnpm --filter @muonhub/muography validate`. Do not edit.",
      "",
      `Bounds: \`bounds.json\`, SHA-256 \`${createHash("sha256").update(boundsText.replace(/\r\n/g, "\n")).digest("hex").slice(0, 16)}\`, committed before the first run.`,
      "Tools: EcoMug 3.0 (d7401ea), PUMAS 1.2.3 (529976e) with pumas-materials (d00fd31). Sea level.",
      "The declared 30 000 000 EcoMug muons were made in 4 parallel runs, seeds 20261223 to 20261226, not in one.",
      "",
      `**${checks.length - missed.length} of ${checks.length} comparisons within their bound.**`,
      "",
      "| Comparison | Tool | MuonHub | Difference | Bound | |",
      "|---|---|---|---|---|---|",
      ...table,
      "",
      "## What it means for an opacity",
      "",
      "Added after the first run; no bound was declared. If the sky were EcoMug's, the opacity MuonHub",
      "reports would be too high by:",
      "",
      `| Zenith | Matter in front of the detector (g/cm²) | ${OPACITIES.map((x) => `X = ${x}`).join(" | ")} |`,
      "|---|---|---|---|---|---|---|---|",
      ...bias,
      "",
    ].join("\n"),
  );
  expect(missed.map((c) => c.what).sort()).toEqual([...NOT_MET].sort());
});

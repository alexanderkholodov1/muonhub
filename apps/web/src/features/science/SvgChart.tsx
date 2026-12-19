"use client";

/**
 * A plain SVG chart for the science pages (spec 0095): lines, points or bars, optional error bars,
 * linear or log-y scale, horizontal reference lines. SVG (not uPlot) because these charts have
 * non-time axes (scatter, Bland–Altman, histograms) and must export to PNG with their card.
 * Absent values are simply absent: a line breaks at a gap, never drops to zero.
 */
import React, { forwardRef, type ReactNode } from "react";
import { t } from "@/i18n/t";

export interface ChartPoint {
  readonly x: number;
  readonly y: number;
  readonly err?: number;
}

export interface ChartSeries {
  readonly label: string;
  readonly points: readonly ChartPoint[];
  readonly kind: "line" | "points" | "bars";
  readonly color?: string;
  /** For lines: break when consecutive x differ by more than this. */
  readonly gapX?: number;
}

export interface ChartProps {
  readonly series: readonly ChartSeries[];
  readonly xLabel: string;
  readonly yLabel: string;
  readonly title: string;
  readonly logY?: boolean;
  /** x values are epoch ms. */
  readonly timeX?: boolean;
  readonly hLines?: readonly { readonly y: number; readonly label: string }[];
  readonly vLines?: readonly { readonly x: number; readonly label: string }[];
  readonly height?: number;
}

const W = 800;
const PAD = { l: 64, r: 16, t: 28, b: 44 };
const COLORS = ["#4cc9f0", "#f72585", "#b5e48c", "#ffd166", "#c77dff", "#90be6d"];

function niceTicks(lo: number, hi: number, n = 5): number[] {
  if (!(hi > lo)) return [lo];
  const step0 = (hi - lo) / n;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= step0) ?? step0;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-12; v += step) out.push(v);
  return out;
}

function fmt(v: number, time: boolean): string {
  if (time) {
    const d = new Date(v);
    return `${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  }
  const a = Math.abs(v);
  if (a !== 0 && (a < 1e-3 || a >= 1e5)) return v.toExponential(1);
  return Number(v.toPrecision(4)).toString();
}

export const SvgChart = forwardRef<SVGSVGElement, ChartProps>(
  function SvgChart(props, ref): ReactNode {
    const H = props.height ?? 320;
    const all = props.series.flatMap((s) => s.points);
    const logY = props.logY === true;
    const ys = all
      .flatMap((p) => [p.y - (p.err ?? 0), p.y + (p.err ?? 0)])
      .concat((props.hLines ?? []).map((h) => h.y))
      .filter((y) => Number.isFinite(y) && (!logY || y > 0));
    const xs = all.map((p) => p.x).concat((props.vLines ?? []).map((v) => v.x));
    if (all.length === 0) {
      return (
        <svg
          ref={ref}
          viewBox={`0 0 ${W} ${H}`}
          className="w-full"
          role="img"
          aria-label={props.title}
        >
          <text x={W / 2} y={H / 2} textAnchor="middle" fill="#9aa4b2">
            {t("science.none")}
          </text>
        </svg>
      );
    }
    let x0 = Math.min(...xs);
    let x1 = Math.max(...xs);
    if (x0 === x1) {
      x0 -= 1;
      x1 += 1;
    }
    const hasBars = props.series.some((s) => s.kind === "bars");
    let y0 = Math.min(...ys, hasBars && !logY ? 0 : Infinity);
    let y1 = Math.max(...ys);
    if (logY) {
      y0 = Math.log10(Math.max(y0, 1e-12));
      y1 = Math.log10(y1);
    }
    if (y0 === y1) {
      y0 -= 1;
      y1 += 1;
    }
    const span = y1 - y0;
    y0 -= span * 0.05;
    y1 += span * 0.05;
    const px = (x: number): number => PAD.l + ((x - x0) / (x1 - x0)) * (W - PAD.l - PAD.r);
    const py = (y: number): number => {
      const v = logY ? Math.log10(Math.max(y, 1e-12)) : y;
      return H - PAD.b - ((v - y0) / (y1 - y0)) * (H - PAD.t - PAD.b);
    };
    const yTicks = logY
      ? niceTicks(Math.floor(y0), Math.ceil(y1))
          .filter((e) => Number.isInteger(e))
          .map((e) => 10 ** e)
      : niceTicks(y0, y1);
    const xTicks = niceTicks(x0, x1);
    const barW = (s: ChartSeries): number => {
      const sorted = [...s.points].map((p) => p.x).sort((a, b) => a - b);
      let d = Infinity;
      for (let i = 1; i < sorted.length; i++)
        d = Math.min(d, (sorted[i] as number) - (sorted[i - 1] as number));
      return Number.isFinite(d) ? Math.max(1, (px(x0 + d) - px(x0)) * 0.9) : 8;
    };
    return (
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
        role="img"
        aria-label={props.title}
        xmlns="http://www.w3.org/2000/svg"
        fontFamily="monospace"
        fontSize="11"
      >
        <rect x="0" y="0" width={W} height={H} fill="#0b0f17" />
        <text x={PAD.l} y={16} fill="#e6edf3" fontSize="13">
          {props.title}
        </text>
        {yTicks.map((v) => (
          <g key={`y${v}`}>
            <line x1={PAD.l} x2={W - PAD.r} y1={py(v)} y2={py(v)} stroke="#252c3b" />
            <text x={PAD.l - 4} y={py(v) + 4} textAnchor="end" fill="#9aa4b2">
              {fmt(v, false)}
            </text>
          </g>
        ))}
        {xTicks.map((v) => (
          <g key={`x${v}`}>
            <line x1={px(v)} x2={px(v)} y1={PAD.t} y2={H - PAD.b} stroke="#1b2130" />
            <text x={px(v)} y={H - PAD.b + 14} textAnchor="middle" fill="#9aa4b2">
              {fmt(v, props.timeX === true)}
            </text>
          </g>
        ))}
        <text x={(PAD.l + W - PAD.r) / 2} y={H - 6} textAnchor="middle" fill="#9aa4b2">
          {props.xLabel}
        </text>
        <text
          x={12}
          y={(PAD.t + H - PAD.b) / 2}
          fill="#9aa4b2"
          transform={`rotate(-90 12 ${(PAD.t + H - PAD.b) / 2})`}
          textAnchor="middle"
        >
          {props.yLabel}
        </text>
        {(props.hLines ?? []).map((h) => (
          <g key={`h${h.label}`}>
            <line
              x1={PAD.l}
              x2={W - PAD.r}
              y1={py(h.y)}
              y2={py(h.y)}
              stroke="#ffd166"
              strokeDasharray="4 3"
            />
            <text x={W - PAD.r - 2} y={py(h.y) - 3} textAnchor="end" fill="#ffd166">
              {h.label}
            </text>
          </g>
        ))}
        {(props.vLines ?? []).map((v) => (
          <g key={`v${v.label}`}>
            <line
              x1={px(v.x)}
              x2={px(v.x)}
              y1={PAD.t}
              y2={H - PAD.b}
              stroke="#ffd166"
              strokeDasharray="4 3"
            />
            <text x={px(v.x) + 3} y={PAD.t + 10} fill="#ffd166">
              {v.label}
            </text>
          </g>
        ))}
        {props.series.map((s, si) => {
          const color = s.color ?? COLORS[si % COLORS.length];
          const pts = [...s.points]
            .sort((a, b) => a.x - b.x)
            .filter((p) => Number.isFinite(p.y) && (!logY || p.y > 0));
          if (s.kind === "bars") {
            const w = barW(s);
            return (
              <g key={s.label} fill={color} opacity={0.8}>
                {pts.map((p) => (
                  <rect
                    key={p.x}
                    x={px(p.x) - w / 2}
                    width={w}
                    y={Math.min(py(p.y), py(logY ? 10 ** y0 : 0))}
                    height={Math.abs(py(logY ? 10 ** y0 : 0) - py(p.y))}
                  />
                ))}
              </g>
            );
          }
          const segments: ChartPoint[][] = [];
          for (const p of pts) {
            const last = segments[segments.length - 1];
            const prev = last?.[last.length - 1];
            if (
              last === undefined ||
              (s.gapX !== undefined && prev !== undefined && p.x - prev.x > s.gapX)
            )
              segments.push([p]);
            else last.push(p);
          }
          return (
            <g key={s.label} stroke={color} fill={color}>
              {s.kind === "line" &&
                segments.map((seg, i) => (
                  <polyline
                    key={i}
                    fill="none"
                    strokeWidth={1.5}
                    points={seg.map((p) => `${px(p.x)},${py(p.y)}`).join(" ")}
                  />
                ))}
              {pts.map((p) =>
                p.err === undefined ? null : (
                  <line
                    key={`e${p.x}`}
                    x1={px(p.x)}
                    x2={px(p.x)}
                    y1={py(p.y - p.err)}
                    y2={py(p.y + p.err)}
                    strokeWidth={1}
                    opacity={0.6}
                  />
                ),
              )}
              {s.kind === "points" &&
                pts.map((p) => <circle key={`p${p.x}-${p.y}`} cx={px(p.x)} cy={py(p.y)} r={2.2} />)}
            </g>
          );
        })}
        {props.series.map((s, si) => (
          <text
            key={`l${s.label}`}
            x={W - PAD.r - 4}
            y={PAD.t + 14 * (si + 1)}
            textAnchor="end"
            fill={s.color ?? COLORS[si % COLORS.length]}
          >
            {s.label}
          </text>
        ))}
      </svg>
    );
  },
);

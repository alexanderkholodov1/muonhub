"use client";

/** The devices of a station in space (spec 0102 FR3): drag it, or use the two sliders. */
import React, { useRef, useState, type ReactNode } from "react";
import { t } from "@/i18n/t";
import { facesOf, project, type Plate3D } from "./box3d";

const W = 480;
const H = 320;

export function AssemblyView3D({ plates }: { plates: readonly Plate3D[] }): ReactNode {
  const [yaw, setYaw] = useState(30);
  const [pitch, setPitch] = useState(25);
  const held = useRef<{ x: number; y: number } | null>(null);
  if (plates.length === 0) return null;
  const mid = (k: "x" | "y" | "z"): number =>
    (Math.min(...plates.map((p) => p[k])) + Math.max(...plates.map((p) => p[k]))) / 2;
  const c = { x: mid("x"), y: mid("y"), z: mid("z") };
  const centred = plates.map((p) => ({ ...p, x: p.x - c.x, y: p.y - c.y, z: p.z - c.z }));
  // The scale fits every angle, so nothing grows or shrinks while turning.
  const reach = Math.max(...centred.map((p) => Math.hypot(p.x, p.y, p.z) + p.side * 0.75), 1);
  const s = (Math.min(W, H) / 2 - 16) / reach;
  const at = (x: number, y: number): string =>
    `${(W / 2 + x * s).toFixed(1)},${(H / 2 - y * s).toFixed(1)}`;
  const turn = (value: number): number => ((((value + 180) % 360) + 360) % 360) - 180;
  return (
    <figure className="max-w-xl space-y-3">
      <svg
        viewBox={`0 0 ${String(W)} ${String(H)}`}
        className="w-full cursor-grab touch-pan-y rounded-md bg-background"
        role="img"
        aria-label={t("lab.view3d.label", { count: plates.length })}
        onPointerDown={(e) => {
          held.current = { x: e.clientX, y: e.clientY };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (held.current === null) return;
          setYaw(turn(yaw - (e.clientX - held.current.x) * 0.5));
          setPitch(Math.max(0, Math.min(90, pitch + (e.clientY - held.current.y) * 0.5)));
          held.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={() => (held.current = null)}
        onPointerCancel={() => (held.current = null)}
      >
        {facesOf(centred, yaw, pitch).map((f, i) => (
          <polygon
            key={i}
            points={f.points.map(([x, y]) => at(x, y)).join(" ")}
            fill="#4cc9f0"
            fillOpacity={0.35 + 0.55 * f.light}
            stroke="#0b0f17"
          />
        ))}
        {centred.map((p) => {
          const [x, y] = project([p.x, p.y, p.z], yaw, pitch);
          return (
            <text
              key={p.id}
              x={W / 2 + x * s}
              y={H / 2 - y * s}
              textAnchor="middle"
              fontSize="12"
              className="fill-text"
              stroke="var(--color-background)"
              strokeWidth={3}
              paintOrder="stroke"
            >
              {p.label}
            </text>
          );
        })}
      </svg>
      <figcaption className="flex flex-wrap gap-6">
        <label className="flex items-center gap-2">
          {t("lab.view3d.turn")}
          <input
            type="range"
            min={-180}
            max={180}
            value={Math.round(yaw)}
            onChange={(e) => setYaw(Number(e.target.value))}
          />
        </label>
        <label className="flex items-center gap-2">
          {t("lab.view3d.height")}
          <input
            type="range"
            min={0}
            max={90}
            value={Math.round(pitch)}
            onChange={(e) => setPitch(Number(e.target.value))}
          />
        </label>
      </figcaption>
    </figure>
  );
}

"use client";

/**
 * Assembly editor of a station (spec 0095 FR17; B-M3-01): positions (cm) and tilt of each device,
 * a 2D side-view schematic (looking along x: y across, z up; tilt is a rotation about x), and the
 * computed acceptance of each adjacent stacked pair with expected true and accidental rates.
 * Plates are drawn and integrated as squares of the device's active area (assumption, labelled).
 */
import React, { useState, type ReactNode } from "react";
import type { v2 } from "@muonhub/shared";
import { assemblyExpectation, type Plate } from "@muonhub/physics";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { useProofsOfConcept } from "@/lib/useProofsOfConcept";
import { AssemblyView3D } from "@/features/lab/AssemblyView3D";
import { errorMessage } from "@/lib/errors";
import { t } from "@/i18n/t";
import { HOUR_MS, readMinutes } from "./data";

interface Row {
  deviceId: string;
  include: boolean;
  x: number;
  y: number;
  z: number;
  tiltDeg: number;
}

export function plateOf(device: v2.Device, r: Pick<Row, "x" | "y" | "z" | "tiltDeg">): Plate {
  const side = Math.sqrt(device.geometry.activeAreaCm2);
  return { x: r.x, y: r.y, z: r.z, widthCm: side, lengthCm: side, tiltDeg: r.tiltDeg };
}

/** Adjacent pairs from top to bottom (by height). */
export function adjacentPairs<T extends { z: number }>(rows: readonly T[]): [T, T][] {
  const sorted = [...rows].sort((a, b) => b.z - a.z);
  const out: [T, T][] = [];
  for (let i = 0; i + 1 < sorted.length; i++) out.push([sorted[i] as T, sorted[i + 1] as T]);
  return out;
}

function SideView({ rows, devices }: { rows: Row[]; devices: v2.Device[] }): ReactNode {
  const W = 480;
  const H = 260;
  const plates = rows
    .filter((r) => r.include)
    .map((r) => ({ r, d: devices.find((d) => d.id === r.deviceId) }))
    .filter((p): p is { r: Row; d: v2.Device } => p.d !== undefined);
  if (plates.length === 0) return null;
  const ys = plates.flatMap(({ r, d }) => [
    r.y - Math.sqrt(d.geometry.activeAreaCm2),
    r.y + Math.sqrt(d.geometry.activeAreaCm2),
  ]);
  const zs = plates.flatMap(({ r }) => [r.z - 5, r.z + 5]);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  const z0 = Math.min(...zs);
  const z1 = Math.max(...zs);
  const s = Math.min((W - 40) / Math.max(y1 - y0, 1), (H - 40) / Math.max(z1 - z0, 1));
  const px = (y: number): number => 20 + (y - y0) * s;
  const pz = (z: number): number => H - 20 - (z - z0) * s;
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full max-w-xl"
      role="img"
      aria-label={t("science.assembly.sideView")}
    >
      <rect width={W} height={H} fill="#0b0f17" />
      {plates.map(({ r, d }) => {
        const side = Math.sqrt(d.geometry.activeAreaCm2);
        const th = Math.max(d.geometry.thicknessCm, 0.3);
        return (
          <g key={r.deviceId} transform={`rotate(${-r.tiltDeg} ${px(r.y)} ${pz(r.z)})`}>
            <rect
              x={px(r.y - side / 2)}
              y={pz(r.z) - (th * s) / 2}
              width={side * s}
              height={Math.max(th * s, 2)}
              fill="#4cc9f0"
              opacity={0.8}
            />
            <text x={px(r.y + side / 2) + 4} y={pz(r.z) + 4} fill="#e6edf3" fontSize="11">
              {t("science.assembly.plateLabel", { label: d.label, z: r.z })}
            </text>
          </g>
        );
      })}
      <text x={8} y={14} fill="#9aa4b2" fontSize="10">
        {t("science.assembly.axes")}
      </text>
    </svg>
  );
}

/** Null while the plates overlap or cross, as they do while a position is being typed. */
function expectationOf(
  ...args: Parameters<typeof assemblyExpectation>
): ReturnType<typeof assemblyExpectation> | null {
  try {
    return assemblyExpectation(...args);
  } catch (e) {
    if (e instanceof RangeError) return null;
    throw e;
  }
}

export function AssemblyEditor({
  stationId,
  canEdit,
}: {
  stationId: string;
  canEdit: boolean;
}): ReactNode {
  const provider = useDataProvider();
  const res = useResource(provider === null ? null : `assembly:${stationId}`, async () => {
    if (provider === null) throw new Error("no provider");
    const [devices, assembly, streams] = await Promise.all([
      provider.listDevices(stationId),
      provider.getAssembly(stationId),
      provider.listStreams(stationId),
    ]);
    return { devices: devices.items, assembly, streams: streams.items };
  });
  const proofs = useProofsOfConcept();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [tauMs, setTauMs] = useState(10);
  const [singles, setSingles] = useState<Record<string, number>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (res.status !== "ready")
    return res.status === "error" ? <p role="alert">{res.error}</p> : null;
  const { devices, assembly, streams } = res.data;
  const current: Row[] =
    rows ??
    devices.map((d, i) => {
      const m = assembly?.members.find((x) => x.deviceId === d.id);
      return m === undefined
        ? { deviceId: d.id, include: false, x: 0, y: 0, z: -10 * i, tiltDeg: 0 }
        : {
            deviceId: d.id,
            include: true,
            x: m.position.x,
            y: m.position.y,
            z: m.position.z,
            tiltDeg: m.tiltDeg,
          };
    });
  const edit = (i: number, patch: Partial<Row>): void =>
    setRows(current.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const included = current.filter((r) => r.include);
  const pairs = adjacentPairs(included);
  const deviceOf = (id: string): v2.Device => devices.find((d) => d.id === id) as v2.Device;

  async function save(): Promise<void> {
    if (provider === null) return;
    setBusy(true);
    setMsg(null);
    try {
      await provider.putAssembly({
        schemaVersion: 2,
        stationId,
        members: included.map((r) => ({
          deviceId: r.deviceId,
          position: { x: r.x, y: r.y, z: r.z },
          tiltDeg: r.tiltDeg,
        })),
        updatedAt: Date.now(),
      });
      setMsg(t("science.assembly.saved"));
    } catch (e) {
      setMsg(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function measureSingles(): Promise<void> {
    if (provider === null) return;
    setBusy(true);
    setMsg(null);
    try {
      const toTs = Math.floor(Date.now() / 60_000) * 60_000;
      const out: Record<string, number> = {};
      for (const r of included) {
        const stream = streams.find((s) => s.deviceId === r.deviceId);
        if (stream === undefined) continue;
        const ms = await readMinutes(provider, stream.id, toTs - 24 * HOUR_MS, toTs);
        let n = 0;
        let live = 0;
        for (const m of ms) {
          n += m.n;
          live += (m.liveMs ?? 60_000) / 1000;
        }
        if (live > 0) out[r.deviceId] = n / live;
      }
      setSingles(out);
    } catch (e) {
      setMsg(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const control = "w-20 rounded-md border border-border bg-surface px-2 py-1";
  return (
    <section className="space-y-4 rounded-md border border-border bg-surface p-6">
      <h2 className="text-2xl font-semibold">{t("science.assembly.title")}</h2>
      <p className="text-sm text-secondary">{t("science.assembly.intro")}</p>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-secondary">
            <th>{t("science.assembly.device")}</th>
            <th>{t("science.assembly.include")}</th>
            <th>{t("science.assembly.x")}</th>
            <th>{t("science.assembly.y")}</th>
            <th>{t("science.assembly.z")}</th>
            <th>{t("science.assembly.tilt")}</th>
          </tr>
        </thead>
        <tbody>
          {current.map((r, i) => (
            <tr key={r.deviceId}>
              <td>{deviceOf(r.deviceId).label}</td>
              <td>
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={r.include}
                  onChange={(e) => edit(i, { include: e.target.checked })}
                  aria-label={t("science.assembly.include")}
                />
              </td>
              {(["x", "y", "z", "tiltDeg"] as const).map((k) => (
                <td key={k}>
                  <input
                    className={control}
                    type="number"
                    disabled={!canEdit}
                    aria-label={`${deviceOf(r.deviceId).label} ${k}`}
                    value={r[k]}
                    min={k === "tiltDeg" ? 0 : undefined}
                    max={k === "tiltDeg" ? 90 : undefined}
                    onChange={(e) => edit(i, { [k]: Number(e.target.value) })}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <SideView rows={current} devices={devices} />
      {proofs && (
        <AssemblyView3D
          plates={included.map((r) => {
            const d = deviceOf(r.deviceId);
            return {
              id: r.deviceId,
              label: d.label,
              x: r.x,
              y: r.y,
              z: r.z,
              side: Math.sqrt(d.geometry.activeAreaCm2),
              thickness: d.geometry.thicknessCm,
              tiltDeg: r.tiltDeg,
            };
          })}
        />
      )}
      <div className="flex flex-wrap items-end gap-4">
        <label className="flex flex-col text-sm">
          {t("science.assembly.tau")}
          <input
            className={control}
            type="number"
            value={tauMs}
            onChange={(e) => setTauMs(Number(e.target.value))}
          />
        </label>
        <button
          className="rounded-md border border-border px-3 py-1.5"
          disabled={busy || included.length < 2}
          onClick={() => void measureSingles()}
        >
          {t("science.assembly.measure")}
        </button>
        {canEdit && (
          <button
            className="rounded-md border border-accent px-3 py-1.5 text-accent"
            disabled={busy}
            onClick={() => void save()}
          >
            {t("science.assembly.save")}
          </button>
        )}
      </div>
      {msg !== null && <p role="status">{msg}</p>}
      {pairs.length > 0 && (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-secondary">
              <th>{t("science.assembly.pair")}</th>
              <th>{t("science.assembly.etendue")}</th>
              <th>{t("science.assembly.etendueCos2")}</th>
              <th>{t("science.assembly.fraction")}</th>
              <th>{t("science.assembly.expectedPair")}</th>
              <th>{t("science.assembly.expectedAcc")}</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {pairs.map(([a, b]) => {
              const da = deviceOf(a.deviceId);
              const db = deviceOf(b.deviceId);
              const r1 = singles[a.deviceId] ?? 0;
              const r2 = singles[b.deviceId] ?? 0;
              const e = expectationOf(plateOf(da, a), plateOf(db, b), r1, r2, tauMs / 1000);
              if (e === null)
                return (
                  <tr key={`${a.deviceId}-${b.deviceId}`}>
                    <td className="font-sans">
                      {t("science.assembly.pairLabel", { top: da.label, bottom: db.label })}
                    </td>
                    <td className="font-sans" colSpan={5}>
                      {t("science.assembly.impossible")}
                    </td>
                  </tr>
                );
              const measured =
                singles[a.deviceId] !== undefined && singles[b.deviceId] !== undefined;
              return (
                <tr key={`${a.deviceId}-${b.deviceId}`}>
                  <td className="font-sans">
                    {t("science.assembly.pairLabel", { top: da.label, bottom: db.label })}
                  </td>
                  <td>{e.acceptance.etendue.toPrecision(4)}</td>
                  <td>{e.acceptance.etendueCos2.toPrecision(4)}</td>
                  <td>{t("science.percent", { value: (100 * e.geometricFraction).toFixed(1) })}</td>
                  <td>{measured ? `${e.expectedPairRate.toExponential(2)} s⁻¹` : "—"}</td>
                  <td>{measured ? `${e.expectedAccidentalRate.toExponential(2)} s⁻¹` : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <p className="text-sm text-secondary">{t("science.assembly.note")}</p>
    </section>
  );
}

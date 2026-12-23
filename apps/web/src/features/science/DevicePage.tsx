"use client";

/**
 * `/app/device?id=` (spec 0095 FR18; B-M3-01, B-M3-06): the device's data and geometry (editable by
 * station writers) and its calibration manager.
 */
import React, { useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { v2 } from "@muonhub/shared";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { errorMessage } from "@/lib/errors";
import { t } from "@/i18n/t";
import { useAuth } from "@/features/auth/AuthProvider";
import {
  canManageDevicesAndStreams,
  resolveStationRole,
} from "@muonhub/app-core/stations/resolve-role";
import { CalibrationManager } from "./CalibrationManager";

function GeometryEditor({
  device,
  canEdit,
  onSaved,
}: {
  device: v2.Device;
  canEdit: boolean;
  onSaved: () => void;
}): ReactNode {
  const provider = useDataProvider();
  const [g, setG] = useState<v2.Geometry>(device.geometry);
  const [msg, setMsg] = useState<string | null>(null);
  const control = "w-28 rounded-md border border-border bg-surface px-2 py-1";
  async function save(): Promise<void> {
    if (provider === null) return;
    setMsg(null);
    try {
      const geometry: v2.Geometry =
        g.orientation === "tilted"
          ? g
          : {
              activeAreaCm2: g.activeAreaCm2,
              thicknessCm: g.thicknessCm,
              material: g.material,
              orientation: g.orientation,
            };
      await provider.updateDevice(device.id, { geometry });
      setMsg(t("science.device.saved"));
      onSaved();
    } catch (e) {
      setMsg(errorMessage(e));
    }
  }
  return (
    <section className="space-y-3 rounded-md border border-border bg-surface p-6">
      <h2 className="text-2xl font-semibold">{t("science.device.geometry")}</h2>
      <div className="flex flex-wrap gap-4">
        <label className="flex flex-col text-sm">
          {t("science.device.area")}
          <input
            className={control}
            type="number"
            disabled={!canEdit}
            value={g.activeAreaCm2}
            onChange={(e) => setG({ ...g, activeAreaCm2: Number(e.target.value) })}
          />
        </label>
        <label className="flex flex-col text-sm">
          {t("science.device.thickness")}
          <input
            className={control}
            type="number"
            disabled={!canEdit}
            value={g.thicknessCm}
            onChange={(e) => setG({ ...g, thicknessCm: Number(e.target.value) })}
          />
        </label>
        <label className="flex flex-col text-sm">
          {t("science.device.material")}
          <input
            className={control}
            disabled={!canEdit}
            value={g.material}
            onChange={(e) => setG({ ...g, material: e.target.value })}
          />
        </label>
        <label className="flex flex-col text-sm">
          {t("science.device.orientation")}
          <select
            className={control}
            disabled={!canEdit}
            value={g.orientation}
            onChange={(e) =>
              setG({ ...g, orientation: e.target.value as v2.Geometry["orientation"] })
            }
          >
            {(["horizontal", "vertical", "tilted"] as const).map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </label>
        {g.orientation === "tilted" && (
          <label className="flex flex-col text-sm">
            {t("science.assembly.tilt")}
            <input
              className={control}
              type="number"
              min={0}
              max={90}
              disabled={!canEdit}
              value={g.tiltDeg ?? 0}
              onChange={(e) => setG({ ...g, tiltDeg: Number(e.target.value) })}
            />
          </label>
        )}
      </div>
      {canEdit && (
        <button
          className="rounded-md border border-accent px-3 py-1.5 text-accent"
          onClick={() => void save()}
        >
          {t("science.device.save")}
        </button>
      )}
      {msg !== null && <p role="status">{msg}</p>}
    </section>
  );
}

export function DevicePage(): ReactNode {
  const id = useSearchParams().get("id");
  const provider = useDataProvider();
  const { user } = useAuth();
  const res = useResource(
    provider === null || user === null || id === null ? null : `device:${id}`,
    async () => {
      if (provider === null || user === null || id === null) throw new Error("no provider");
      const device = await provider.getDevice(id);
      if (device === null) return null;
      const station = await provider.getStation(device.stationId);
      const role =
        station === null ? "non-member" : await resolveStationRole(provider, station, user.uid);
      const streams = (await provider.listStreams(device.stationId)).items.filter(
        (s) => s.deviceId === device.id,
      );
      return { device, station, role, streams };
    },
  );
  if (id === null || id === "") return <p role="alert">{t("science.device.missingId")}</p>;
  if (res.status === "loading") return <p role="status">{t("state.loading")}</p>;
  if (res.status === "error") return <p role="alert">{res.error}</p>;
  if (res.data === null) return <p role="alert">{t("error.notFound")}</p>;
  const { device, station, role, streams } = res.data;
  const canEdit = canManageDevicesAndStreams(role);
  return (
    <div className="space-y-8">
      <div>
        {station !== null && (
          <Link className="text-secondary underline" href={`/app/station?id=${station.id}`}>
            {station.name}
          </Link>
        )}
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">{device.label}</h1>
        <p className="text-secondary">
          {[
            t("science.device.type", {
              id: device.deviceType.id,
              version: device.deviceType.version,
            }),
            ...(device.serial === undefined ? [] : [device.serial]),
            device.status,
          ].join(t("ui.separator"))}
        </p>
        <ul className="mt-2">
          {streams.map((s) => (
            <li key={s.id}>
              <Link className="underline" href={`/app/stream?id=${s.id}`}>
                {t("science.device.stream", { id: s.id })}
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <GeometryEditor device={device} canEdit={canEdit} onSaved={res.reload} />
      <CalibrationManager device={device} streamIds={streams.map((s) => s.id)} canEdit={canEdit} />
    </div>
  );
}

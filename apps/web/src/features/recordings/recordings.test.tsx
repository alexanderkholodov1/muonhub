/** Spec 0108 FR1, FR5, FR6, FR8 on the web. */
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { v2 as dp } from "@muonhub/data-provider";
import { v2 } from "@muonhub/shared";
import { AuthProvider } from "@/features/auth/AuthProvider";
import { DataProviderRoot } from "@/lib/data/DataProviderContext";
import { t } from "@/i18n/t";
import { RecordingSection } from "./RecordingSection";
import { SpaceNotice, SpaceSection } from "./Space";
import { piecesToRows } from "./pieces";

afterEach(cleanup);
const MIN = 60_000;

async function world() {
  const store = new dp.MemoryStore();
  const provider = dp.createMemoryProviderV2({ store });
  const me = await provider.createAccount("a@example.org", "password123");
  const [stationId, streamId] = [dp.newStationId(), dp.newStreamId()];
  const station: v2.Station = {
    schemaVersion: 2,
    id: stationId,
    ownerUid: me.uid,
    name: "Lab",
    location: { lat: 0, lon: 0, altitudeM: 0, city: "Quito", countryCode: "EC" },
    publicPrecision: "city",
    visibility: "private",
    timezone: "America/Guayaquil",
    createdAt: 1,
    updatedAt: 1,
  };
  const stream: v2.Stream = {
    schemaVersion: 2,
    id: streamId,
    ownerUid: me.uid,
    stationId,
    deviceId: "dev1",
    status: "active",
    createdAt: 1,
  };
  store.plantDoc(`stations/${stationId}`, station);
  store.plantDoc(`streams/${streamId}`, stream);
  const from = Math.floor(Date.now() / MIN) * MIN - 120 * MIN;
  const text = v2.encodeRawLines([
    { ts: from, text: "1\t91" },
    { ts: from + 3 * MIN, text: "2\t92" },
  ]);
  const data = new Uint8Array(gzipSync(text));
  await provider.putRawPiece({
    data,
    piece: {
      schemaVersion: 2,
      id: `${String(from)}-s1`,
      streamId,
      sessionId: "s1",
      fromTs: from,
      toTs: from + 3 * MIN,
      lines: 2,
      minutes: 1,
      bytes: data.length,
      sha256: createHash("sha256").update(text).digest("hex"),
      createdAt: Date.now(),
    },
  });
  const show = (ui: React.ReactNode) =>
    render(
      <DataProviderRoot provider={provider}>
        <AuthProvider>{ui}</AuthProvider>
      </DataProviderRoot>,
    );
  return { store, provider, me, station, stream, from, text, bytes: data.length, show };
}

describe("complete recordings on the web", () => {
  it("lets the owner choose, says what a conversion loses, converts and restores", async () => {
    const user = userEvent.setup();
    const w = await world();
    w.show(<RecordingSection stream={w.stream} station={w.station} onChanged={() => undefined} />);
    const complete = await screen.findByRole("radio", { name: /Complete/ });
    await waitFor(() => expect((complete as HTMLInputElement).matches(":disabled")).toBe(false));
    await user.click(complete);
    await waitFor(async () =>
      expect((await w.provider.getStream(w.stream.id))?.recording).toBe("complete"),
    );

    await user.click(await screen.findByRole("button", { name: t("recording.convert.review") }));
    expect(await screen.findByText(t("recording.convert.missing", { count: 1 }))).toBeTruthy();
    await user.click(screen.getByRole("button", { name: t("recording.convert.confirm") }));
    const back = await screen.findByRole("button", { name: t("recording.restore") });
    expect((await w.provider.getStorageOverview()).bytes).toBe(0);
    await user.click(back);
    await screen.findByText(t("recording.restored"));
    expect((await w.provider.getStorageOverview()).bytes).toBe(w.bytes);
  });

  it("shows the space, and warns at home only when it is almost full", async () => {
    const w = await world();
    const first = w.show(<SpaceNotice />);
    await waitFor(() => expect(first.container.textContent).toBe(""));
    first.unmount();
    w.store.plantDoc(`storageUse/${w.me.uid}`, {
      uid: w.me.uid,
      bytes: v2.PERSON_SPACE_BYTES,
      updatedAt: 1,
    });
    const second = w.show(<SpaceNotice />);
    expect((await screen.findByRole("alert")).textContent).toContain(t("space.full"));
    second.unmount();
    w.show(<SpaceSection />);
    expect(await screen.findByText(/100 MB in use of 100 MB/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Lab" })).toBeTruthy();
  });

  it("writes the download with the time of every line", async () => {
    const w = await world();
    const rows = piecesToRows(w.text, w.from).trimEnd().split("\n");
    expect(rows).toHaveLength(2);
    expect(rows[1]).toBe(
      `${new Date(w.from + 3 * MIN).toISOString()}\t${String(w.from + 3 * MIN)}\t2\t92`,
    );
  });
});

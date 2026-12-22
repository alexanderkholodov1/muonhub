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
import { readFirebaseConfig } from "./own-link";
import { OwnRecordings } from "./OwnStorage";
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

/** A person's own project, in memory. */
function fakeOwn(password: string, corrupt = false): dp.OwnStorage {
  const kept = new Map<string, dp.RawPieceUpload>();
  let uid: string | null = null;
  return {
    projectId: "my-muons",
    uid: () => uid,
    signIn: async (_email, typed) => {
      if (typed !== password) throw new dp.DataProviderError("invalid-credentials");
      uid = "me";
      return { uid };
    },
    signOut: async () => undefined,
    getRefreshToken: () => null,
    restore: async () => undefined,
    putRawPiece: async (u) => {
      kept.set(u.piece.id, u);
      return "stored";
    },
    listRawPieces: async () => ({
      items: [...kept.values()].map((u) => u.piece),
      quarantine: { count: 0, samples: [] },
    }),
    getRawPieceData: async (_s, id) =>
      corrupt ? new Uint8Array([0]) : (kept.get(id)?.data ?? new Uint8Array()),
  };
}

describe("the person's own project (spec 0109)", () => {
  const open = async (w: Awaited<ReturnType<typeof world>>, own: dp.OwnStorage) => {
    const user = userEvent.setup();
    await w.provider.setOwnStorage({ apiKey: "AIzaSyExample0123", projectId: "my-muons" });
    const live = (await w.provider.listRawPieces(w.stream.id)).items;
    const results: { ok: boolean; text: string }[] = [];
    w.show(
      <OwnRecordings
        streamId={w.stream.id}
        live={live}
        canMove
        onMoved={(m) => void results.push(m)}
        connect={() => own}
      />,
    );
    await user.type(await screen.findByLabelText(t("own.email")), "me@example.org");
    await user.type(screen.getByLabelText(t("own.password")), "secret1");
    await user.click(screen.getByRole("button", { name: t("own.open") }));
    await user.click(await screen.findByRole("button", { name: /Move .* from MuonHub/ }));
    await waitFor(() => expect(results).toHaveLength(1));
    return results[0];
  };
  it("moves the recordings there and frees the space in MuonHub", async () => {
    const w = await world();
    const own = fakeOwn("secret1");
    expect(await open(w, own)).toMatchObject({ ok: true });
    expect((await own.listRawPieces(w.stream.id)).items).toHaveLength(1);
    expect((await w.provider.getStorageOverview()).bytes).toBe(0);
  });
  it("keeps MuonHub's copy when what comes back is not the same", async () => {
    const w = await world();
    expect(await open(w, fakeOwn("secret1", true))).toMatchObject({ ok: false });
    expect((await w.provider.getStorageOverview()).bytes).toBe(w.bytes);
  });
  it("reads the configuration as Firebase shows it", () => {
    const want = { apiKey: "AIzaSy-x_1", projectId: "my-muons" };
    expect(
      readFirebaseConfig(
        'const firebaseConfig = {\n apiKey: "AIzaSy-x_1",\n projectId: "my-muons" };',
      ),
    ).toEqual(want);
    expect(readFirebaseConfig(JSON.stringify(want))).toEqual(want);
    expect(readFirebaseConfig("hello")).toBeNull();
  });
});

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

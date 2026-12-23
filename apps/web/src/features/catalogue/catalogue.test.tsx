import React, { type ReactNode } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { v2 as dp } from "@muonhub/data-provider";
import { v2 } from "@muonhub/shared";
import { DataProviderRoot } from "@/lib/data/DataProviderContext";
import { AuthProvider } from "@/features/auth/AuthProvider";
import { t } from "@/i18n/t";
import { CataloguePage } from "./CataloguePage";
import { DeviceTypePage } from "./DeviceTypePage";
import { TerminalPage } from "./TerminalPage";

const navigation = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/app/device-types",
  useSearchParams: () => new URLSearchParams(navigation.query),
}));

afterEach(cleanup);

// CosmicWatch-like lines, no header: event id, time in seconds, then readings.
const SAMPLE = Array.from(
  { length: 30 },
  (_, i) =>
    `${i + 5} ${(12.5 + i * 0.41).toFixed(3)} 0 ${3000 + ((i * 37) % 500)} ${(95.5 + (i % 7)).toFixed(1)} 24.1`,
).join("\n");

function mount(provider: dp.DataProviderV2, children: ReactNode) {
  return render(
    <DataProviderRoot provider={provider}>
      <AuthProvider>{children}</AuthProvider>
    </DataProviderRoot>,
  );
}

async function signedIn() {
  const store = new dp.MemoryStore();
  const provider = dp.createMemoryProviderV2({ store });
  const user = await provider.createAccount("author@example.test", "password123");
  return { store, provider, user };
}

const typeOf = (
  id: string,
  status: v2.DeviceTypeStatus,
  authorUid: string,
  labels?: v2.DeviceTypeLabel[],
) =>
  v2.DeviceTypeSchema.parse({
    ...v2.MUNRA,
    id,
    name: `Detector ${id}`,
    version: 1,
    status,
    authorUid,
    ...(labels === undefined ? {} : { labels }),
    createdAt: Date.now() - 1000,
  });

describe("configuration terminal (spec 0098 CA4)", () => {
  it("turns a pasted sample into a valid draft and saves it", async () => {
    const { provider, user } = await signedIn();
    mount(provider, <TerminalPage />);
    fireEvent.change(screen.getByLabelText(t("terminal.sample")), { target: { value: SAMPLE } });
    fireEvent.click(screen.getByRole("button", { name: t("terminal.detect") }));
    expect(screen.getByRole("status").textContent).toContain("6 columns");
    // The proposal maps the first column to the event id; the person may change any column.
    expect(
      (screen.getByLabelText(`${t("catalogue.type.quantity")} 0`) as HTMLSelectElement).value,
    ).toBe("eventId");
    fireEvent.change(screen.getByLabelText(t("terminal.id")), { target: { value: "myCounter" } });
    fireEvent.change(screen.getByLabelText(t("terminal.typeName")), {
      target: { value: "My counter" },
    });
    fireEvent.click(screen.getByRole("button", { name: t("terminal.check") }));
    expect(screen.getByText(t("terminal.ok"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t("terminal.save") }));
    await waitFor(() =>
      expect(screen.getByText(t("terminal.saved"), { exact: false })).toBeTruthy(),
    );
    const saved = await provider.getDeviceType("myCounter");
    expect(saved).toMatchObject({ status: "draft", authorUid: user.uid, name: "My counter" });
    expect(saved?.parser.fields.some((f) => f.quantity === "eventId")).toBe(true);
  });

  it("blocks publishing while the check finds problems", async () => {
    const { provider } = await signedIn();
    mount(provider, <TerminalPage />);
    fireEvent.change(screen.getByLabelText(t("terminal.sample")), { target: { value: SAMPLE } });
    fireEvent.click(screen.getByRole("button", { name: t("terminal.detect") }));
    // Move the event id to column 3, whose values go up and down: an event id never decreases.
    fireEvent.change(screen.getByLabelText(`${t("catalogue.type.quantity")} 0`), {
      target: { value: "ignored" },
    });
    fireEvent.change(screen.getByLabelText(`${t("catalogue.type.quantity")} 3`), {
      target: { value: "eventId" },
    });
    fireEvent.change(screen.getByLabelText(`${t("catalogue.type.unit")} 3`), {
      target: { value: "count" },
    });
    fireEvent.change(screen.getByLabelText(t("terminal.id")), { target: { value: "x1" } });
    fireEvent.change(screen.getByLabelText(t("terminal.typeName")), { target: { value: "X" } });
    fireEvent.click(screen.getByRole("button", { name: t("terminal.check") }));
    expect(screen.getByText(t("terminal.problems"))).toBeTruthy();
    const publish = screen.getByRole("button", { name: t("catalogue.action.community") });
    expect((publish as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("catalogue (spec 0098 CA4)", () => {
  it("shows status, labels and open reports", async () => {
    const { store, provider, user } = await signedIn();
    await provider.publishDeviceType(typeOf("mine1", "draft", user.uid));
    await provider.setDeviceTypeStatus("mine1", 1, "community");
    store.docs.set("deviceTypes/old1", typeOf("old1", "verified", "someoneElse01", ["deprecated"]));
    await provider.addDeviceTypeFeedback({
      schemaVersion: 2,
      id: dp.newCatalogueId(),
      typeId: "mine1",
      authorUid: user.uid,
      kind: "report",
      body: "Pressure looks off by ten.",
      resolved: false,
      createdAt: Date.now(),
    });
    mount(provider, <CataloguePage />);
    await waitFor(() => expect(screen.getByText("Detector mine1")).toBeTruthy());
    expect(screen.getByText("Detector old1")).toBeTruthy();
    expect(screen.getAllByText(t("catalogue.status.community")).length).toBeGreaterThan(0);
    expect(screen.getByText(t("catalogue.label.deprecated"))).toBeTruthy();
    expect(screen.getByText(t("catalogue.openReports", { count: 1 }))).toBeTruthy();
    expect(screen.getByText(t("catalogue.mine"))).toBeTruthy();
  });

  it("a type's page offers only the moves its viewer may make, and resolves a report", async () => {
    const { provider, user } = await signedIn();
    await provider.publishDeviceType(typeOf("mine2", "draft", user.uid));
    await provider.setDeviceTypeStatus("mine2", 1, "community");
    await provider.addDeviceTypeFeedback({
      schemaVersion: 2,
      id: "fbOne",
      typeId: "mine2",
      authorUid: user.uid,
      kind: "report",
      body: "Unit of column 4?",
      resolved: false,
      createdAt: Date.now(),
    });
    navigation.query = "id=mine2";
    mount(provider, <DeviceTypePage />);
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Detector mine2" })).toBeTruthy(),
    );
    expect(screen.getByRole("button", { name: t("catalogue.action.review") })).toBeTruthy();
    expect(screen.queryByRole("button", { name: t("catalogue.action.verified") })).toBeNull();
    expect(screen.queryByText(t("catalogue.action.labels"))).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t("catalogue.feedback.resolve") }));
    await waitFor(() => expect(screen.getByText(t("catalogue.feedback.resolved"))).toBeTruthy());
  });
});

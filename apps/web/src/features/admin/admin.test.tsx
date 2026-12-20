import React, { type ReactNode } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { v2 as dp } from "@muonhub/data-provider";
import { DataProviderRoot } from "@/lib/data/DataProviderContext";
import { AuthProvider } from "@/features/auth/AuthProvider";
import { t } from "@/i18n/t";
import { AdminPage } from "./AdminPage";
import { parseFigure } from "./usage";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/app/admin",
  useSearchParams: () => new URLSearchParams(""),
}));

afterEach(cleanup);

function mount(provider: dp.DataProviderV2, children: ReactNode) {
  return render(
    <DataProviderRoot provider={provider}>
      <AuthProvider>{children}</AuthProvider>
    </DataProviderRoot>,
  );
}

async function signedIn(admin: boolean) {
  const store = new dp.MemoryStore();
  const provider = dp.createMemoryProviderV2({ store });
  const user = await provider.createAccount("admin@example.test", "password123");
  if (admin) store.docs.set(`admins/${user.uid}`, { uid: user.uid, addedBy: user.uid, addedAt: 1 });
  return { store, provider, user };
}

describe("admin area", () => {
  it("tells a non-admin the page is not for them", async () => {
    const { provider } = await signedIn(false);
    mount(provider, <AdminPage />);
    expect(await screen.findByText(t("admin.notAllowed"))).toBeTruthy();
  });

  it("shows status and runway from readings, and saves a new reading", async () => {
    const { provider, user } = await signedIn(true);
    const day = 86_400_000;
    const now = Date.now();
    for (const [ago, bytes] of [
      [10, 100e6],
      [0, 200e6],
    ] as const) {
      await provider.addUsageReading({
        schemaVersion: 2,
        id: dp.newOperationsId(),
        takenAt: now - ago * day,
        source: "console",
        recordedBy: user.uid,
        values: { rtdbStorageBytes: bytes },
      });
    }
    mount(provider, <AdminPage />);
    const row = await screen.findByTestId("usage-rtdbStorageBytes");
    // 200 MB of 1 GB; +10 MB a day → 80 days left.
    expect(row.textContent).toContain("20.0 %");
    expect(row.textContent).toContain("≈ 80 days");
    expect(screen.getByTestId("usage-overall").textContent).toContain(t("admin.status.healthy"));

    fireEvent.change(screen.getByLabelText(/Firestore — reads today/), {
      target: { value: "45000" },
    });
    fireEvent.click(screen.getByRole("button", { name: t("admin.usage.add") }));
    expect(await screen.findByText(t("admin.usage.added"))).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByTestId("usage-overall").textContent).toContain(t("admin.status.critical")),
    );
  });
});

describe("parseFigure", () => {
  it("reads plain numbers and console units, and flags the rest", () => {
    expect(parseFigure("")).toBeUndefined();
    expect(parseFigure("1,234")).toBe(1234);
    expect(parseFigure("1.5 GB")).toBe(1.5e9);
    expect(parseFigure("350mb")).toBe(350e6);
    expect(parseFigure("lots")).toBeNaN();
  });
});

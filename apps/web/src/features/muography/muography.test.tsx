import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { v2 as dp } from "@muonhub/data-provider";
import { DataProviderRoot } from "@/lib/data/DataProviderContext";
import { t } from "@/i18n/t";
import { MuographyPage } from "./MuographyPage";

afterEach(cleanup);

describe("MuographyPage", () => {
  const provider = {
    listMyStations: () => Promise.resolve({ items: [], nextCursor: null }),
    listSharedWithMe: () => Promise.resolve({ items: [], nextCursor: null }),
  } as unknown as dp.DataProviderV2;

  it("shows the notice and computes feasibility for the planned geometry", async () => {
    render(
      <DataProviderRoot provider={provider}>
        <MuographyPage />
      </DataProviderRoot>,
    );
    expect(screen.getByRole("heading", { level: 1, name: t("muography.title") })).toBeTruthy();
    expect(screen.getByText(t("muography.notice"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t("muography.feasibility.compute") }));
    expect(await screen.findByText(t("muography.feasibility.median"))).toBeTruthy();
    expect(screen.getByRole("img", { name: t("muography.feasibility.exposure") })).toBeTruthy();
  });

  it("says so when no station has a muograph", async () => {
    render(
      <DataProviderRoot provider={provider}>
        <MuographyPage />
      </DataProviderRoot>,
    );
    fireEvent.click(screen.getByLabelText(t("muography.source.stream")));
    expect(await screen.findByText(t("muography.stream.none"))).toBeTruthy();
  });
});

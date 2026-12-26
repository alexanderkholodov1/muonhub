/** A form sent again after a lost answer creates one record, not two. */
import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { v2 as dp } from "@muonhub/data-provider";
import ErrorPage from "@/app/error";
import { AuthProvider } from "@/features/auth/AuthProvider";
import { StationForm } from "@/features/stations/StationForm";
import { DataProviderRoot } from "@/lib/data/DataProviderContext";
import { t } from "@/i18n/t";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
afterEach(cleanup);

it("keeps the id between tries and opens the station the first one saved", async () => {
  const provider = dp.createMemoryProviderV2({ store: new dp.MemoryStore() });
  await provider.createAccount("a@example.org", "password123");
  const create = provider.createStation.bind(provider);
  let tries = 0;
  provider.createStation = async (station) => {
    await create(station);
    if (++tries === 1) throw new dp.DataProviderError("outcome-unknown");
  };
  render(
    <DataProviderRoot provider={provider}>
      <AuthProvider>
        <StationForm mode="create" />
      </AuthProvider>
    </DataProviderRoot>,
  );
  await userEvent.type(await screen.findByLabelText(t("station.field.name")), "Roof");
  await userEvent.click(screen.getByLabelText(t("station.visibility.private")));
  const send = screen.getByRole("button", { name: t("station.createSubmit") });
  await userEvent.click(send);
  expect((await screen.findByRole("alert")).textContent).toBe(t("error.outcomeUnknown"));
  // The first try was saved as private; what the person sees when sending again is what stays.
  await userEvent.type(screen.getByLabelText(t("station.field.name")), " two");
  await userEvent.click(screen.getByLabelText(t("station.visibility.institution")));
  await userEvent.click(send);
  await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
  const { items } = await provider.listMyStations();
  expect(items.map((s) => s.name)).toEqual(["Roof two"]);
  expect(items[0]?.visibility).toBe("institution");
  expect(replace).toHaveBeenCalledWith(`/app/station?id=${items[0]?.id ?? ""}`);
});

it("shows a way out when a page fails, without the technical text", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const reset = vi.fn();
  render(<ErrorPage error={new Error("secret detail")} reset={reset} />);
  expect(screen.queryByText(/secret detail/)).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: t("crash.retry") }));
  expect(reset).toHaveBeenCalledOnce();
  expect(log).toHaveBeenCalled();
  log.mockRestore();
});

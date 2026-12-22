"use client";

import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { readRawConfig } from "@/lib/config";

/** Whether the proofs of concept are shown (spec 0102): the admin's flag, or always on localhost. */
export function useProofsOfConcept(): boolean {
  const provider = useDataProvider();
  const local = readRawConfig().USE_EMULATORS === "1";
  const flags = useResource(
    provider === null || local ? null : "flags:proofs",
    async () => (await provider?.getFeatureFlags())?.flags.proofsOfConcept ?? false,
  );
  return local || (flags.status === "ready" && flags.data);
}

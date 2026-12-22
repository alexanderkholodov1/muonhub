"use client";

/**
 * The open connection to the person's own project (spec 0109). It lives in memory while the page is
 * open: neither the password nor the session of that project is stored anywhere.
 */
import React, { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import type { v2 as dp } from "@muonhub/data-provider";
import { useAuth } from "@/features/auth/AuthProvider";

interface Opened {
  own: dp.OwnStorage;
  /** The MuonHub account that opened it. */
  by: string;
}

interface OwnStorageState {
  own: dp.OwnStorage | null;
  setOwn: (own: dp.OwnStorage | null) => void;
}

const Context = createContext<[Opened | null, (opened: Opened | null) => void]>([
  null,
  () => undefined,
]);

export function OwnStorageRoot({ children }: { children: ReactNode }): ReactNode {
  const state = useState<Opened | null>(null);
  return <Context.Provider value={state}>{children}</Context.Provider>;
}

/** Another person who signs in on the same tab never finds the connection of the one before. */
export function useOwnStorage(): OwnStorageState {
  const [opened, setOpened] = useContext(Context);
  const uid = useAuth().user?.uid;
  return useMemo(
    () => ({
      own: opened !== null && opened.by === uid ? opened.own : null,
      setOwn: (own) => setOpened(own === null || uid === undefined ? null : { own, by: uid }),
    }),
    [opened, uid, setOpened],
  );
}

"use client";

/**
 * The open connection to the person's own project (spec 0109). It lives in memory while the page is
 * open: neither the password nor the session of that project is stored anywhere.
 */
import React, { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import type { v2 as dp } from "@muonhub/data-provider";

interface OwnStorageState {
  own: dp.OwnStorage | null;
  setOwn: (own: dp.OwnStorage | null) => void;
}

const Context = createContext<OwnStorageState>({ own: null, setOwn: () => undefined });

export function OwnStorageRoot({ children }: { children: ReactNode }): ReactNode {
  const [own, setOwn] = useState<dp.OwnStorage | null>(null);
  const value = useMemo(() => ({ own, setOwn }), [own]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export const useOwnStorage = (): OwnStorageState => useContext(Context);

"use client";

import React, { useEffect, type ReactNode } from "react";
import { CrashPage } from "@/components/CrashPage";

/** A failure inside any page. */
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}): ReactNode {
  useEffect(() => console.error("Page failed", error), [error]);
  return <CrashPage retry={reset} />;
}

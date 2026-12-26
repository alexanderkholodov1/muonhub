"use client";

import React, { useEffect, type ReactNode } from "react";
import { CrashPage } from "@/components/CrashPage";
import "./globals.css";

/** A failure of the root layout or its providers: this page replaces them, so it brings its own document. */
export default function GlobalError({ error }: { error: Error & { digest?: string } }): ReactNode {
  useEffect(() => console.error("Application failed", error), [error]);
  return (
    <html lang="en" data-theme="dark">
      <body className="min-h-screen bg-bg text-text antialiased">
        <CrashPage retry={() => window.location.reload()} />
      </body>
    </html>
  );
}

import React, { type ReactNode } from "react";
import { t } from "@/i18n/t";

/** What a person sees when a screen fails: what to do, never the technical text. */
export function CrashPage({ retry }: { retry: () => void }): ReactNode {
  return (
    <main id="main" className="mx-auto max-w-2xl px-6 py-24 text-center">
      <h1 className="text-3xl font-semibold">{t("crash.title")}</h1>
      <p role="alert" className="mt-4 text-secondary">
        {t("crash.body")}
      </p>
      <p className="mt-8 flex justify-center gap-6">
        <button className="underline" onClick={retry}>
          {t("crash.retry")}
        </button>
        {/* A full load, not a client navigation: whatever failed starts again from zero. */}
        <a className="underline" href="/">
          {t("notFound.back")}
        </a>
      </p>
    </main>
  );
}

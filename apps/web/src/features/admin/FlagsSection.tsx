"use client";

/**
 * Feature flags (OPS-14, D13): read-only here. They are published in Firebase Remote Config, so
 * this section shows what the site reads now and links to the console.
 */
import React, { type ReactNode } from "react";
import { v2 } from "@muonhub/shared";
import { v2 as dp } from "@muonhub/data-provider";
import { readRawConfig } from "@/lib/config";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";
import { t } from "@/i18n/t";

export function FlagsSection(): ReactNode {
  const provider = useDataProvider();
  const flags = useResource(provider === null ? null : "flags", async () => {
    if (provider === null) throw new dp.DataProviderError("unauthenticated");
    return provider.getFeatureFlags();
  });
  const project = readRawConfig().FIREBASE_PROJECT_ID;
  return (
    <section aria-labelledby="flags-title" className="space-y-3">
      <h2 id="flags-title" className="text-2xl font-semibold">
        {t("admin.flags.title")}
      </h2>
      <p className="text-muted">{t("admin.flags.help")}</p>
      {flags.status === "loading" ? <p role="status">{t("state.loading")}</p> : null}
      {flags.status === "error" ? <p role="alert">{flags.error}</p> : null}
      {flags.status === "ready" ? (
        <>
          <p role={flags.data.status === "failed" ? "alert" : undefined}>
            {t(`admin.flags.status.${flags.data.status}`)}
          </p>
          <ul className="space-y-1">
            {v2.FEATURE_FLAGS.map((name) => (
              <li key={name}>
                <code>{name}</code>
                {t("admin.flags.sep")}
                {flags.data.flags[name] ? t("admin.flags.on") : t("admin.flags.off")}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {project !== undefined ? (
        <a
          className="underline"
          href={`https://console.firebase.google.com/project/${encodeURIComponent(project)}/config`}
          rel="noreferrer"
          target="_blank"
        >
          {t("admin.flags.console")}
        </a>
      ) : null}
    </section>
  );
}

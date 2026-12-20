"use client";

/**
 * Current announcements (spec 0099 FR9), shown to signed-in users under the header. One bounded
 * query per page load; a failure to load them hides the banner and never blocks the page.
 */
import React, { useState, type ReactNode } from "react";
import { v2 as dp } from "@muonhub/data-provider";
import { useDataProvider } from "@/lib/data/DataProviderContext";
import { useResource } from "@/lib/data/useResource";

export function AnnouncementBanner({ uid }: { uid: string }): ReactNode {
  const provider = useDataProvider();
  const [nowMs] = useState(() => Date.now());
  const open = useResource(provider === null ? null : `banner:${uid}`, async () => {
    if (provider === null) throw new dp.DataProviderError("unavailable");
    return provider.listOpenAnnouncements();
  });
  if (open.status !== "ready") return null;
  const current = open.data.items.filter((a) => a.startsAt <= nowMs && a.endsAt > nowMs);
  if (current.length === 0) return null;
  return (
    <div className="mx-auto max-w-6xl space-y-2 px-6 pb-4">
      {current.map((a) => (
        <p
          key={a.id}
          role={a.level === "warning" ? "alert" : "status"}
          data-testid="announcement"
          className={`rounded-md border px-4 py-2 ${a.level === "warning" ? "border-warning" : "border-border"}`}
        >
          {a.text}
        </p>
      ))}
    </div>
  );
}

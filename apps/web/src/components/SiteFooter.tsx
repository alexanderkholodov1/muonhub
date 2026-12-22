"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { FolderGit2, Mail } from "lucide-react";
import { t, type MessageKey } from "@/i18n/t";
import { BUILD_VERSION, CONTACT_EMAIL, REPO_URL } from "@/lib/build";

const PAGES: readonly { href: string; label: MessageKey }[] = [
  { href: "/", label: "nav.home" },
  { href: "/live", label: "nav.live" },
  { href: "/network", label: "nav.network" },
  { href: "/science", label: "nav.science" },
  { href: "/join", label: "nav.join" },
  { href: "/data", label: "nav.data" },
  { href: "/about", label: "nav.about" },
  { href: "/docs", label: "nav.docs" },
  { href: "/privacy", label: "nav.privacy" },
  { href: "/terms", label: "nav.terms" },
];

/** The public pages' footer, a night band in both themes, with every public page. */
export function SiteFooter(): ReactNode {
  return (
    <footer className="surface-night border-t border-border">
      <div className="mx-auto grid max-w-6xl gap-8 px-6 py-12 text-sm text-secondary md:grid-cols-[2fr_1fr]">
        <div className="space-y-3">
          <p className="flex items-center gap-2 text-base text-text">
            <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-full bg-brand" />
            {t("landing.footer.about")}
          </p>
          <p>{t("landing.footer.origin")}</p>
          <p className="text-muted">{t("landing.footer.dataNote")}</p>
          <p className="font-mono text-xs text-muted">
            {t("landing.footer.version", { version: BUILD_VERSION })}
          </p>
        </div>
        <nav aria-label={t("nav.footer")} className="flex flex-col gap-2">
          {PAGES.map((page) => (
            <Link key={page.href} href={page.href} className="hover:text-text">
              {t(page.label)}
            </Link>
          ))}
          <a
            className="inline-flex items-center gap-2 hover:text-text"
            href={`mailto:${CONTACT_EMAIL}`}
          >
            <Mail size={16} aria-hidden="true" />
            {t("landing.footer.contact")}
          </a>
          <a className="inline-flex items-center gap-2 hover:text-text" href={REPO_URL}>
            <FolderGit2 size={16} aria-hidden="true" />
            {t("landing.footer.source")}
          </a>
        </nav>
      </div>
    </footer>
  );
}

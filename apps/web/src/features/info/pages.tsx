"use client";

import React, { type ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import { t } from "@/i18n/t";
import { BUILD_VERSION, CONTACT_EMAIL, REPO_URL, repoFile } from "@/lib/build";
import { HISTORY, REFERENCES } from "./content";
import { InfoPage } from "./InfoPage";

const linkClass = "inline-flex items-center gap-1 text-accent underline underline-offset-4";

function References(): ReactNode {
  return (
    <ol className="mt-8 max-w-4xl list-decimal space-y-3 pl-6 text-base text-secondary">
      {REFERENCES.map((reference) => (
        <li key={reference.text}>
          {reference.text}{" "}
          {reference.href !== undefined ? (
            <a className={linkClass} href={reference.href}>
              {reference.href.replace(/^https:\/\//, "")}
            </a>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

/** `/science` (spec 0093 FR1): the physics, worded against THEORETICAL-FOUNDATION. */
export function SciencePage(): ReactNode {
  return (
    <InfoPage
      eyebrow="science.eyebrow"
      heading="science.title"
      lead="science.lead"
      sections={[
        {
          id: "showers",
          title: "science.showers.title",
          paragraphs: ["science.showers.p1", "science.showers.p2", "science.showers.p3"],
        },
        {
          id: "muon",
          title: "science.muon.title",
          paragraphs: ["science.muon.p1", "science.muon.p2"],
        },
        {
          id: "detector",
          title: "science.detector.title",
          paragraphs: ["science.detector.p1", "science.detector.p2", "science.detector.p3"],
        },
        {
          id: "noise",
          title: "science.noise.title",
          paragraphs: ["science.noise.p1", "science.noise.p2"],
        },
        {
          id: "corrections",
          title: "science.corrections.title",
          cards: [
            {
              title: "science.corrections.deadTime.title",
              body: "science.corrections.deadTime.body",
            },
            {
              title: "science.corrections.pressure.title",
              body: "science.corrections.pressure.body",
            },
            {
              title: "science.corrections.temperature.title",
              body: "science.corrections.temperature.body",
            },
          ],
          note: "science.corrections.note",
        },
        {
          id: "coincidence",
          title: "science.coincidence.title",
          paragraphs: ["science.coincidence.p1"],
        },
        {
          id: "ecuador",
          title: "science.ecuador.title",
          paragraphs: ["science.ecuador.p1", "science.ecuador.p2"],
        },
        {
          id: "space-weather",
          title: "science.space.title",
          paragraphs: ["science.space.p1", "science.space.p2"],
        },
        { id: "references", title: "science.references.title", extra: <References /> },
      ]}
      actions={[
        { href: "/#live-data", label: "landing.hero.cta.lastHour", primary: true },
        { href: "/join", label: "nav.join" },
      ]}
    />
  );
}

function History(): ReactNode {
  return (
    <div
      className="mt-8 overflow-x-auto"
      role="region"
      tabIndex={0}
      aria-label={t("about.history.table")}
    >
      <table className="w-full min-w-[36rem] border-collapse text-left text-base">
        <thead>
          <tr className="border-b border-border text-sm text-muted">
            <th scope="col" className="py-3 pr-6 font-medium">
              {t("about.history.version")}
            </th>
            <th scope="col" className="py-3 pr-6 font-medium">
              {t("about.history.name")}
            </th>
            <th scope="col" className="py-3 font-medium">
              {t("about.history.what")}
            </th>
          </tr>
        </thead>
        <tbody>
          {HISTORY.map((row) => (
            <tr key={row.version} className="border-b border-border align-top">
              <td className="whitespace-nowrap py-3 pr-6 font-mono tabular-nums">{row.version}</td>
              <td className="whitespace-nowrap py-3 pr-6 font-semibold">{row.name}</td>
              <td className="py-3 text-secondary">{t(row.what)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** `/about` (spec 0093 FR2): who is behind MuonHub, its history, where it stands. No contact yet. */
export function AboutPage(): ReactNode {
  return (
    <InfoPage
      eyebrow="about.eyebrow"
      heading="about.title"
      lead="about.lead"
      sections={[
        {
          id: "who",
          title: "about.who.title",
          cards: [
            { title: "about.who.creator.title", body: "about.who.creator.body" },
            { title: "about.who.lab.title", body: "about.who.lab.body" },
            { title: "about.who.firmware.title", body: "about.who.firmware.body" },
          ],
        },
        {
          id: "history",
          title: "about.history.title",
          paragraphs: ["about.history.intro"],
          extra: <History />,
        },
        {
          id: "now",
          title: "about.now.title",
          paragraphs: ["about.now.p1", "about.now.p2"],
          extra: (
            <p className="mt-6">
              <a className={linkClass} href={REPO_URL}>
                {t("landing.footer.source")}
                <ExternalLink size={16} aria-hidden="true" />
              </a>
            </p>
          ),
        },
        {
          id: "contact",
          title: "about.contact.title",
          extra: (
            <p className="mt-6 max-w-3xl text-lg text-secondary">
              {t("about.contact.body")}{" "}
              <a className={linkClass} href={`mailto:${CONTACT_EMAIL}`}>
                {CONTACT_EMAIL}
              </a>
            </p>
          ),
        },
      ]}
    />
  );
}

/** `/join` (spec 0093 FR3): how to add a station, as it works today. */
export function JoinPage(): ReactNode {
  return (
    <InfoPage
      eyebrow="join.eyebrow"
      heading="join.title"
      lead="join.lead"
      actions={[
        { href: "/signup", label: "landing.network.cta.join", primary: true },
        { href: "/network", label: "landing.network.cta.map" },
      ]}
      sections={[
        {
          id: "steps",
          title: "join.steps.title",
          steps: [
            { title: "join.step.account.title", body: "join.step.account.body" },
            { title: "join.step.station.title", body: "join.step.station.body" },
            { title: "join.step.device.title", body: "join.step.device.body" },
            { title: "join.step.stream.title", body: "join.step.stream.body" },
            { title: "join.step.agent.title", body: "join.step.agent.body" },
            { title: "join.step.share.title", body: "join.step.share.body" },
          ],
          extra: (
            <p className="mt-8">
              <a className={linkClass} href={repoFile("docs/operations/AGENT.md")}>
                {t("join.agentGuide")}
                <ExternalLink size={16} aria-hidden="true" />
              </a>
            </p>
          ),
          note: "join.later",
          actions: [{ href: "/signup", label: "landing.network.cta.join", primary: true }],
        },
      ]}
    />
  );
}

/** `/data` (spec 0093 FR4): licences, what a minute holds, how to cite; no downloads yet. */
export function DataPage(): ReactNode {
  return (
    <InfoPage
      eyebrow="data.eyebrow"
      heading="data.title"
      lead="data.lead"
      sections={[
        {
          id: "licences",
          title: "data.licences.title",
          cards: [
            { title: "data.licence.data.title", body: "data.licence.data.body" },
            { title: "data.licence.code.title", body: "data.licence.code.body" },
            { title: "data.licence.private.title", body: "data.licence.private.body" },
          ],
        },
        { id: "minute", title: "data.record.title", paragraphs: ["data.record.p1"] },
        {
          id: "cite",
          title: "data.cite.title",
          paragraphs: ["data.cite.p1"],
          extra: (
            <div className="mt-6 max-w-4xl space-y-3 rounded-xl border border-border bg-surface p-6 font-mono text-sm leading-relaxed">
              <p className="break-words">
                {t("data.cite.software", { version: BUILD_VERSION, url: REPO_URL })}
              </p>
              <p className="break-words">{t("data.cite.station")}</p>
            </div>
          ),
        },
        { id: "download", title: "data.download.title", paragraphs: ["data.download.p1"] },
      ]}
    />
  );
}

/** `/docs` (spec 0094 FR5): how to use MuonHub, and the questions people ask. */
export function DocsPage(): ReactNode {
  return (
    <InfoPage
      eyebrow="docs.eyebrow"
      heading="docs.title"
      lead="docs.lead"
      sections={[
        {
          id: "start",
          title: "docs.start.title",
          steps: [
            { title: "docs.start.account.title", body: "docs.start.account.body" },
            { title: "docs.start.station.title", body: "docs.start.station.body" },
            { title: "docs.start.agent.title", body: "docs.start.agent.body" },
            { title: "docs.start.look.title", body: "docs.start.look.body" },
          ],
          actions: [{ href: "/join", label: "nav.join", primary: true }],
        },
        {
          id: "questions",
          title: "docs.faq.title",
          cards: [
            { title: "docs.faq.gap.title", body: "docs.faq.gap.body" },
            { title: "docs.faq.muon.title", body: "docs.faq.muon.body" },
            { title: "docs.faq.pressure.title", body: "docs.faq.pressure.body" },
            { title: "docs.faq.complete.title", body: "docs.faq.complete.body" },
            { title: "docs.faq.space.title", body: "docs.faq.space.body" },
            { title: "docs.faq.leave.title", body: "docs.faq.leave.body" },
          ],
        },
      ]}
    />
  );
}

/** `/privacy` (spec 0094 FR5). The maintainer approves these words before a release. */
export function PrivacyPage(): ReactNode {
  return (
    <InfoPage
      eyebrow="privacy.eyebrow"
      heading="privacy.title"
      lead="privacy.lead"
      sections={[
        {
          id: "kept",
          title: "privacy.kept.title",
          cards: [
            { title: "privacy.kept.account.title", body: "privacy.kept.account.body" },
            { title: "privacy.kept.station.title", body: "privacy.kept.station.body" },
            { title: "privacy.kept.data.title", body: "privacy.kept.data.body" },
          ],
        },
        {
          id: "where",
          title: "privacy.where.title",
          paragraphs: ["privacy.where.p1", "privacy.where.p2", "privacy.where.p3"],
        },
        {
          id: "rights",
          title: "privacy.rights.title",
          paragraphs: ["privacy.rights.p1", "privacy.rights.p2", "privacy.rights.p3"],
        },
      ]}
    />
  );
}

/** `/terms` (spec 0094 FR5). The maintainer approves these words before a release. */
export function TermsPage(): ReactNode {
  return (
    <InfoPage
      eyebrow="terms.eyebrow"
      heading="terms.title"
      lead="terms.lead"
      sections={[
        { id: "data", title: "terms.data.title", paragraphs: ["terms.data.p1", "terms.data.p2"] },
        { id: "use", title: "terms.use.title", paragraphs: ["terms.use.p1", "terms.use.p2"] },
        {
          id: "limits",
          title: "terms.limits.title",
          paragraphs: ["terms.limits.p1", "terms.limits.p2"],
        },
      ]}
    />
  );
}

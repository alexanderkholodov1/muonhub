"use client";

import Link from "next/link";
import React, { type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { t, type MessageKey } from "@/i18n/t";

export interface InfoAction {
  href: string;
  label: MessageKey;
  primary?: boolean;
}

export interface InfoCard {
  title: MessageKey;
  body: MessageKey;
}

export interface InfoSection {
  id: string;
  eyebrow?: MessageKey;
  title: MessageKey;
  paragraphs?: readonly MessageKey[];
  /** Cards in a grid: short titled facts. */
  cards?: readonly InfoCard[];
  /** Numbered steps, in order. */
  steps?: readonly InfoCard[];
  /** Free content after the text (a table, a citation block, a list of references). */
  extra?: ReactNode;
  note?: MessageKey;
  actions?: readonly InfoAction[];
}

export interface InfoPageProps {
  eyebrow: MessageKey;
  heading: MessageKey;
  lead: MessageKey;
  actions?: readonly InfoAction[];
  sections: readonly InfoSection[];
}

function Actions({ actions }: { actions: readonly InfoAction[] }): ReactNode {
  return (
    <div className="mt-8 flex flex-wrap gap-3">
      {actions.map((action) => (
        <Link
          key={action.href}
          href={action.href}
          className={
            action.primary === true
              ? "inline-flex min-h-11 items-center gap-2 rounded-md bg-brand-fill px-5 py-2 font-medium text-on-brand"
              : "inline-flex min-h-11 items-center gap-2 rounded-md border border-accent bg-surface px-5 py-2 font-medium text-accent"
          }
        >
          {t(action.label)}
          {action.primary === true ? <ArrowRight size={18} aria-hidden="true" /> : null}
        </Link>
      ))}
    </div>
  );
}

function Section({ section, shaded }: { section: InfoSection; shaded: boolean }): ReactNode {
  const titleId = `${section.id}-title`;
  return (
    <section
      id={section.id}
      className={`surface-paper scroll-mt-8 ${shaded ? "bg-surface-2" : ""}`}
      aria-labelledby={titleId}
    >
      <div className="mx-auto max-w-6xl px-6 py-16 sm:py-20">
        {section.eyebrow !== undefined ? (
          <p className="font-mono text-sm uppercase tracking-widest text-cosmic">
            {t(section.eyebrow)}
          </p>
        ) : null}
        <h2 id={titleId} className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
          {t(section.title)}
        </h2>
        {section.paragraphs !== undefined ? (
          <div className="mt-6 max-w-3xl space-y-4 text-lg leading-relaxed text-secondary">
            {section.paragraphs.map((key) => (
              <p key={key}>{t(key)}</p>
            ))}
          </div>
        ) : null}
        {section.cards !== undefined ? (
          <ul className="mt-10 grid gap-4 md:grid-cols-3">
            {section.cards.map((card) => (
              <li key={card.title} className="rounded-xl border border-border bg-surface p-6">
                <h3 className="text-lg font-semibold">{t(card.title)}</h3>
                <p className="mt-2 text-base leading-relaxed text-secondary">{t(card.body)}</p>
              </li>
            ))}
          </ul>
        ) : null}
        {section.steps !== undefined ? (
          <ol className="mt-10 grid gap-4 md:grid-cols-2">
            {section.steps.map((step, index) => (
              <li
                key={step.title}
                className="flex gap-4 rounded-xl border border-border bg-surface p-6"
              >
                <span
                  aria-hidden="true"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent/15 font-mono text-accent"
                >
                  {index + 1}
                </span>
                <div>
                  <h3 className="text-lg font-semibold">{t(step.title)}</h3>
                  <p className="mt-2 text-base leading-relaxed text-secondary">{t(step.body)}</p>
                </div>
              </li>
            ))}
          </ol>
        ) : null}
        {section.extra}
        {section.note !== undefined ? (
          <p className="mt-8 max-w-3xl text-base text-muted">{t(section.note)}</p>
        ) : null}
        {section.actions !== undefined ? <Actions actions={section.actions} /> : null}
      </div>
    </section>
  );
}

/**
 * A static page of the public site (spec 0093): a night hero with the page's title, then sections on
 * paper, alternately shaded; the header and footer shared with the landing.
 */
export function InfoPage({ eyebrow, heading, lead, actions, sections }: InfoPageProps): ReactNode {
  return (
    <>
      <div className="surface-night">
        <SiteHeader overlay />
      </div>
      <main id="main">
        <div className="surface-night relative isolate overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_85%_70%,rgba(157,140,255,0.22),transparent_60%)]"
          />
          <div className="mx-auto max-w-6xl px-6 pb-16 pt-10 sm:pb-20 sm:pt-16">
            <p className="font-mono text-sm uppercase tracking-widest text-cosmic">{t(eyebrow)}</p>
            <h1 className="mt-2 max-w-4xl text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl">
              {t(heading)}
            </h1>
            <p className="mt-5 max-w-3xl text-lg leading-relaxed text-secondary">{t(lead)}</p>
            {actions !== undefined ? <Actions actions={actions} /> : null}
          </div>
        </div>
        {sections.map((section, index) => (
          <Section key={section.id} section={section} shaded={index % 2 === 1} />
        ))}
      </main>
      <SiteFooter />
    </>
  );
}

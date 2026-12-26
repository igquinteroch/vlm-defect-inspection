"use client";

import { ArrowUpRight, Moon, Sun } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { useDataMode } from "@/lib/data-mode";
import {
  AUTHOR_URL,
  LICENSE_URL,
  MODELS_URL,
  REPO_URL,
  VISA_PAPER_URL,
  VISA_URL,
} from "@/lib/links";
import { type Lang, type T, usePreferences } from "@/lib/preferences";

import { Help } from "./help";
import { ExternalLink } from "./ui";

const LANGUAGES: [Lang, string][] = [
  ["en", "English"],
  ["es", "Español"],
];

const screens = (t: T) => [
  { href: "/", label: t("Try it", "Pruébalo") },
  { href: "/operations", label: t("Operations", "Operación") },
  { href: "/evaluation", label: t("How it was evaluated", "Cómo se evaluó") },
];

function title(pathname: string, t: T): string {
  const [, name] = [
    ["/operations/review/", t("Review a board", "Revisar una placa")],
    ["/operations/dashboard", t("Dashboard", "Indicadores")],
    ["/operations/batch", t("Upload a batch", "Subir un lote")],
    ["/operations", t("Review queue", "Cola de revisión")],
    ["/evaluation", t("How it was evaluated", "Cómo se evaluó")],
    ["/settings", t("Settings", "Configuración")],
  ].find(([path]) => pathname.startsWith(path!)) ?? [null, null];
  return name ? `${name} · VLM Defect Inspection` : "VLM Defect Inspection";
}

function Fiducial() {
  return (
    <svg
      viewBox="0 0 32 32"
      className="size-7 shrink-0 text-mint max-[24rem]:hidden"
      aria-hidden="true"
    >
      <circle cx="16" cy="16" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="16" cy="16" r="3" fill="currentColor" />
      <path d="M16 2v7M16 23v7M2 16h7M23 16h7" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

function Preferences() {
  const { lang, setLang, t, theme, toggleTheme } = usePreferences();
  const Icon = theme === "dark" ? Sun : Moon;
  return (
    <div className="flex shrink-0 items-center gap-1 sm:gap-2">
      <div role="group" aria-label={t("Language", "Idioma")} className="flex">
        {LANGUAGES.map(([id, name]) => (
          <button
            key={id}
            type="button"
            lang={id}
            aria-label={name}
            aria-pressed={lang === id}
            onClick={() => setLang(id)}
            className="h-11 px-1.5 text-sm text-silk-dim uppercase hover:text-white aria-pressed:font-semibold aria-pressed:text-white aria-pressed:underline aria-pressed:decoration-mint aria-pressed:decoration-2 aria-pressed:underline-offset-4"
          >
            {id}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={
          theme === "dark"
            ? t("Use the light theme", "Usar el tema claro")
            : t("Use the dark theme", "Usar el tema oscuro")
        }
        className="grid h-11 w-9 place-items-center text-silk-dim hover:text-white"
      >
        <Icon className="size-4.5" aria-hidden="true" />
      </button>
    </div>
  );
}

function Header() {
  const pathname = usePathname();
  const { t } = usePreferences();
  return (
    <header className="sticky top-0 z-30 bg-mask">
      <div className="mx-auto flex max-w-[84rem] flex-wrap items-center px-4 sm:px-8 lg:flex-nowrap">
        <Link href="/" className="flex h-14 items-center gap-2 text-silk sm:gap-3">
          <Fiducial />
          <span className="max-w-20 text-sm leading-tight font-semibold sm:max-w-none sm:text-base">
            VLM Defect Inspection
          </span>
        </Link>
        <Help term="vlm" className="mr-auto text-silk-dim hover:text-white lg:mr-8" />
        <nav
          aria-label={t("Main", "Principal")}
          className="order-last w-full lg:order-none lg:w-auto"
        >
          <ul className="flex gap-x-5 sm:gap-x-7">
            {screens(t).map(({ href, label }) => {
              const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className="flex h-11 items-center border-b-[3px] border-transparent whitespace-nowrap text-silk hover:text-white aria-[current=page]:border-mint aria-[current=page]:font-medium aria-[current=page]:text-white lg:h-14"
                  >
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="flex items-center gap-1 sm:gap-4 lg:ml-auto">
          <Preferences />
          <a
            href={AUTHOR_URL}
            className="flex min-h-11 max-w-18 items-center text-right text-xs leading-tight text-silk-dim hover:text-white sm:max-w-none sm:text-sm"
          >
            <span>
              {t("by", "por")} Ignacio{" "}
              <span className="whitespace-nowrap">
                Quintero
                <ArrowUpRight className="ml-0.5 inline size-3.5" aria-hidden="true" />
              </span>
            </span>
          </a>
        </div>
      </div>
    </header>
  );
}

function Footer() {
  const { access, signOut } = useDataMode();
  const { t } = usePreferences();
  const link = "underline underline-offset-2 hover:text-ink";
  // Without a public demo there is no token, so there is nothing to sign out of.
  const signedIn = access?.admin === true && access.visitor_retention_days !== null;
  return (
    <footer className="mt-auto border-t border-rule">
      <div className="mx-auto max-w-[84rem] px-4 py-6 text-sm text-ink-2 sm:px-8">
        <p className="max-w-4xl text-pretty">
          {t(
            "Portfolio project for a fictional client. Board photos:",
            "Proyecto de portafolio para un cliente ficticio. Fotos de las placas:",
          )}{" "}
          <a className={link} href={VISA_URL}>
            {t("VisA collection", "colección VisA")}
          </a>{" "}
          {t("by Amazon", "de Amazon")},{" "}
          <a className={link} href={LICENSE_URL}>
            CC BY 4.0
          </a>
          {t(", some reduced and converted to WebP.", ", algunas reducidas y convertidas a WebP.")}{" "}
          Zou et al.,{" "}
          <a className={link} href={VISA_PAPER_URL}>
            SPot-the-Difference
          </a>
          , ECCV 2022.
        </p>
        <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
          <ExternalLink href={REPO_URL}>{t("Code on GitHub", "Código en GitHub")}</ExternalLink>
          <ExternalLink href={MODELS_URL}>
            {t("Models on Hugging Face", "Modelos en Hugging Face")}
          </ExternalLink>
          <Link href="/settings" className={link}>
            {access?.admin ? t("Settings", "Configuración") : t("Admin", "Administración")}
          </Link>
          {signedIn && (
            <button type="button" onClick={signOut} className={link}>
              {t("Sign out", "Cerrar sesión")}
            </button>
          )}
        </p>
      </div>
    </footer>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { t } = usePreferences();
  return (
    <div className="flex min-h-dvh flex-col">
      <title>{title(pathname, t)}</title>
      <a
        href="#main"
        className="sr-only z-50 bg-sheet px-4 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {t("Skip to content", "Saltar al contenido")}
      </a>
      <Header />
      <main id="main" className="mx-auto w-full max-w-[84rem] px-4 pt-6 pb-14 sm:px-8 sm:pt-8">
        {children}
      </main>
      <Footer />
    </div>
  );
}

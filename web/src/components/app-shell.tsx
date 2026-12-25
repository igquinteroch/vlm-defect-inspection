"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { useDataMode } from "@/lib/data-mode";
import { LICENSE_URL, MODELS_URL, REPO_URL, VISA_PAPER_URL, VISA_URL } from "@/lib/links";

import { ExternalLink } from "./ui";

const SCREENS = [
  { href: "/", label: "Try it" },
  { href: "/operations", label: "Operations" },
  { href: "/evaluation", label: "How it was evaluated" },
];

function Fiducial() {
  return (
    <svg viewBox="0 0 32 32" className="size-7 shrink-0 text-pad" aria-hidden="true">
      <circle cx="16" cy="16" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="16" cy="16" r="3" fill="currentColor" />
      <path d="M16 2v7M16 23v7M2 16h7M23 16h7" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

function Header() {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-30 bg-mask">
      <div className="mx-auto flex max-w-[84rem] flex-wrap items-center gap-x-10 px-4 sm:px-8">
        <Link href="/" className="flex h-12 items-center gap-3 text-silk sm:h-14">
          <Fiducial />
          <span className="font-semibold">VLM Defect Inspection</span>
        </Link>
        <nav aria-label="Main" className="w-full sm:w-auto">
          <ul className="flex gap-x-5 sm:gap-x-7">
            {SCREENS.map(({ href, label }) => {
              const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className="flex h-11 items-center border-b-[3px] border-transparent whitespace-nowrap text-silk hover:text-white aria-[current=page]:border-pad aria-[current=page]:font-medium aria-[current=page]:text-white sm:h-14"
                  >
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
    </header>
  );
}

function Footer() {
  const { access, signOut } = useDataMode();
  const link = "underline underline-offset-2 hover:text-ink";
  // Without a public demo there is no token, so there is nothing to sign out of.
  const signedIn = access?.admin === true && access.visitor_retention_days !== null;
  return (
    <footer className="mt-auto border-t border-rule">
      <div className="mx-auto max-w-[84rem] px-4 py-6 text-sm text-ink-2 sm:px-8">
        <p className="max-w-4xl text-pretty">
          Portfolio project for a fictional client. Board photos:{" "}
          <a className={link} href={VISA_URL}>
            VisA dataset
          </a>{" "}
          by Amazon,{" "}
          <a className={link} href={LICENSE_URL}>
            CC BY 4.0
          </a>
          , some reduced and converted to WebP. Zou et al.,{" "}
          <a className={link} href={VISA_PAPER_URL}>
            SPot-the-Difference
          </a>
          , ECCV 2022.
        </p>
        <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
          <ExternalLink href={REPO_URL}>Code on GitHub</ExternalLink>
          <ExternalLink href={MODELS_URL}>Models on Hugging Face</ExternalLink>
          <Link href="/settings" className={link}>
            {access?.admin ? "Settings" : "Admin"}
          </Link>
          {signedIn && (
            <button type="button" onClick={signOut} className={link}>
              Sign out
            </button>
          )}
        </p>
      </div>
    </footer>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only z-50 bg-sheet px-4 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <Header />
      <main id="main" className="mx-auto w-full max-w-[84rem] px-4 pt-6 pb-14 sm:px-8 sm:pt-8">
        {children}
      </main>
      <Footer />
    </div>
  );
}

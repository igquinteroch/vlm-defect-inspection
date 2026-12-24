"use client";

import {
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  LineChart,
  Menu,
  ScanSearch,
  Settings2,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Dialog } from "radix-ui";
import { type ReactNode, useState } from "react";

import { useDataMode } from "@/lib/data-mode";
import { LICENSE_URL, MODELS_URL, REPO_URL, VISA_PAPER_URL, VISA_URL } from "@/lib/links";

import { ModeSwitch } from "./mode-switch";
import { ExternalLink } from "./ui";

const SCREENS = [
  { href: "/", label: "Overview", icon: FileText },
  { href: "/inspect", label: "Inspect", icon: ScanSearch },
  { href: "/review", label: "Review queue", icon: ClipboardCheck },
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/results", label: "Results", icon: LineChart },
  { href: "/settings", label: "Settings", icon: Settings2 },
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

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-3 text-silk">
      <Fiducial />
      <span className="leading-tight font-semibold">VLM Defect Inspection</span>
    </Link>
  );
}

function Navigation({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main">
      <ul>
        {SCREENS.map(({ href, label, icon: Icon }) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <li key={href}>
              <Link
                href={href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-3 border-l-[3px] px-5 py-2.5 ${
                  active
                    ? "border-pad bg-mask-deep font-medium text-white"
                    : "border-transparent text-silk hover:bg-mask-deep"
                }`}
              >
                <Icon className="size-[1.125rem] shrink-0" aria-hidden="true" />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function MobileMenu() {
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger
        aria-label="Open menu"
        className="-mr-2 grid size-11 place-items-center text-silk"
      >
        <Menu aria-hidden="true" />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-y-0 right-0 z-50 flex w-72 max-w-[85vw] flex-col overflow-y-auto bg-mask"
        >
          <div className="flex items-center justify-between py-2 pr-2 pl-5">
            <Dialog.Title className="font-semibold text-silk">Menu</Dialog.Title>
            <Dialog.Close
              aria-label="Close menu"
              className="grid size-11 place-items-center text-silk"
            >
              <X aria-hidden="true" />
            </Dialog.Close>
          </div>
          <Navigation onNavigate={() => setOpen(false)} />
          <div className="mt-auto border-t border-mask-line p-5">
            <ModeSwitch />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function DataNotice() {
  const { mode, health, access } = useDataMode();
  if (mode === "demo") {
    return (
      <aside
        aria-label="About this data"
        className="border-b border-[#e2cd96] bg-uncertain-bg px-4 py-2 text-sm text-[#5b3b00] sm:px-8"
      >
        <strong className="font-semibold">
          Demo data from the VisA evaluation, fictional client.
        </strong>{" "}
        Photos and system results are real; dates and past operator decisions are simulated.
      </aside>
    );
  }
  return (
    <aside
      aria-label="About this data"
      className="border-b border-[#b9d9c1] bg-ok-bg px-4 py-2 text-sm text-[#0f4a21] sm:px-8"
    >
      <strong className="font-semibold">Live backend, fictional client.</strong>{" "}
      {health?.vlm_backend === "mock"
        ? "It runs a mock model, so new results are placeholders."
        : "New inspections call a paid model."}
      {access?.admin === false && " The history shows demo boards only."}
    </aside>
  );
}

function Footer() {
  const link = "underline underline-offset-2 hover:text-ink";
  return (
    <footer className="mt-auto border-t border-rule px-4 py-6 text-sm text-ink-2 sm:px-8">
      <p className="max-w-4xl text-pretty">
        Board photos:{" "}
        <a className={link} href={VISA_URL}>
          VisA dataset
        </a>{" "}
        by Amazon,{" "}
        <a className={link} href={LICENSE_URL}>
          CC BY 4.0
        </a>
        , reduced and converted to WebP. Zou et al.,{" "}
        <a className={link} href={VISA_PAPER_URL}>
          SPot-the-Difference
        </a>
        , ECCV 2022.
      </p>
      <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
        <ExternalLink href={REPO_URL}>Code on GitHub</ExternalLink>
        <ExternalLink href={MODELS_URL}>Models on Hugging Face</ExternalLink>
      </p>
    </footer>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { mode } = useDataMode();
  return (
    <div className="lg:grid lg:min-h-dvh lg:grid-cols-[15rem_minmax(0,1fr)]">
      <a
        href="#main"
        className="sr-only z-50 bg-sheet px-4 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-30 flex h-14 items-center justify-between bg-mask px-4 lg:hidden">
        <Brand />
        <MobileMenu />
      </header>
      <header className="hidden bg-mask lg:block">
        <div className="sticky top-0 flex h-dvh flex-col overflow-y-auto">
          <div className="px-5 py-6">
            <Brand />
          </div>
          <Navigation />
          <div className="mt-auto border-t border-mask-line p-5">
            <ModeSwitch />
          </div>
        </div>
      </header>

      <div className="flex min-h-[calc(100dvh-3.5rem)] min-w-0 flex-col lg:min-h-dvh">
        <DataNotice />
        {/* A new key drops the screen's state: demo and live boards must never mix. */}
        <main key={mode} id="main" className="w-full max-w-[78rem] px-4 pt-6 pb-14 sm:px-8 sm:pt-8">
          {children}
        </main>
        <Footer />
      </div>
    </div>
  );
}

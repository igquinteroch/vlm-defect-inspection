import { ArrowUpRight, ChevronRight, TriangleAlert } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

const BUTTON = {
  primary: "bg-action text-on-action hover:bg-action-hover",
  secondary: "border border-rule-strong bg-sheet text-ink hover:bg-well",
  danger: "border border-defect bg-sheet text-defect hover:bg-defect-bg",
};

export const buttonClass = (variant: keyof typeof BUTTON = "primary") =>
  `inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 py-2 font-medium disabled:cursor-not-allowed disabled:opacity-55 ${BUTTON[variant]}`;

export function Button({
  variant = "primary",
  className = "",
  ...props
}: ComponentProps<"button"> & { variant?: keyof typeof BUTTON }) {
  return <button type="button" className={`${buttonClass(variant)} ${className}`} {...props} />;
}

export const inputClass =
  "w-full min-h-11 rounded-md border border-rule-strong bg-sheet px-3 py-2 text-ink disabled:border-rule disabled:bg-well";

export function PageHeader({
  title,
  children,
  actions,
}: {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
      <div className="max-w-2xl">
        <h1 className="text-[1.75rem] leading-tight font-semibold">{title}</h1>
        {children && <p className="mt-2 text-pretty text-ink-2">{children}</p>}
      </div>
      {actions}
    </div>
  );
}

/** A ruled sheet with its title in the top edge, as in an inspection form. */
export function Sheet({
  title,
  note,
  children,
  className = "",
  level = 2,
}: {
  title?: string;
  note?: ReactNode;
  children: ReactNode;
  className?: string;
  level?: 2 | 3;
}) {
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <section className={`rounded-md border bg-sheet ${className}`}>
      {title && (
        <div className="border-b px-4 py-3 sm:px-5">
          <Heading className="font-semibold">{title}</Heading>
          {note && <p className="mt-0.5 text-sm text-ink-2">{note}</p>}
        </div>
      )}
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  );
}

/** Detail that is one click away. A native element: it works with the keyboard and with "find". */
export function Fold({
  title,
  note,
  children,
  onOpen,
}: {
  title: string;
  note?: ReactNode;
  children: ReactNode;
  onOpen?: () => void;
}) {
  return (
    <details
      className="group rounded-md border bg-sheet"
      onToggle={onOpen && ((e) => e.currentTarget.open && onOpen())}
    >
      <summary className="flex min-h-12 list-none items-center gap-3 px-4 py-3 hover:bg-well sm:px-5 [&::-webkit-details-marker]:hidden">
        <ChevronRight
          className="size-4 shrink-0 text-ink-2 transition-transform group-open:rotate-90"
          aria-hidden="true"
        />
        <span>
          <span className="font-semibold">{title}</span>
          {note && <span className="block text-sm text-ink-2">{note}</span>}
        </span>
      </summary>
      <div className="border-t p-4 sm:p-5">{children}</div>
    </details>
  );
}

export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} className="text-action underline underline-offset-2">
      {children}
      <ArrowUpRight className="ml-1 inline size-3.5" aria-hidden="true" />
    </a>
  );
}

export function Notice({
  tone = "info",
  title,
  children,
}: {
  tone?: "info" | "error";
  title: string;
  children?: ReactNode;
}) {
  const colors = tone === "error" ? "border-defect bg-defect-bg" : "border-rule-strong bg-well";
  return (
    <div
      role={tone === "error" ? "alert" : undefined}
      className={`rounded-md border-l-[3px] px-4 py-3 ${colors}`}
    >
      <p className="flex items-center gap-2 font-medium">
        {tone === "error" && <TriangleAlert className="size-4 text-defect" aria-hidden="true" />}
        {title}
      </p>
      {children && <div className="mt-1 text-sm text-ink-2">{children}</div>}
    </div>
  );
}

/** Wide tables scroll inside their own box, reachable with the keyboard. */
export function TableScroll({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className="relative overflow-x-auto">
      {children}
    </div>
  );
}

export const tableClass =
  "w-full border-collapse text-sm tabular-nums [&_td]:border-t [&_td]:px-3 [&_td]:py-2 [&_td]:text-right [&_th]:px-3 [&_th]:py-2 [&_th]:font-medium [&_thead_th]:align-bottom [&_thead_th]:text-right [&_thead_th]:text-ink-2 [&_thead_th:first-child]:text-left [&_tbody_th]:border-t [&_tbody_th]:text-left [&_tbody_th]:whitespace-nowrap";

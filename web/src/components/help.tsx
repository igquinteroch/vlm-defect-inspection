"use client";

import { Info } from "lucide-react";
import { Popover } from "radix-ui";
import { useId, useRef, useState } from "react";

import { glossary, type Term } from "@/lib/glossary";
import { usePreferences } from "@/lib/preferences";

/**
 * The ⓘ beside a technical term. A tooltip alone does not open on a touch screen, so this one opens
 * with the mouse over it, with a tap, and with the keyboard; Escape closes it. Screen readers get the
 * explanation as the button's description, without having to open it.
 */
export function Help({ term, className = "" }: { term: Term; className?: string }) {
  const { t } = usePreferences();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const closing = useRef<ReturnType<typeof setTimeout>>(undefined);
  const id = useId();
  const { name, text } = glossary(t)[term];

  const show = () => {
    clearTimeout(closing.current);
    setOpen(true);
  };
  // With a pause, so the mouse can go from the icon to the text.
  const hide = () => {
    clearTimeout(closing.current);
    closing.current = setTimeout(() => setOpen(false), 150);
  };
  const mouse = {
    onPointerEnter: (e: React.PointerEvent) => e.pointerType === "mouse" && show(),
    onPointerLeave: (e: React.PointerEvent) => e.pointerType === "mouse" && hide(),
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Anchor asChild>
        <button
          ref={button}
          type="button"
          aria-label={t(`What is: ${name}`, `Qué es: ${name}`)}
          aria-describedby={id}
          aria-expanded={open}
          onClick={(e) => {
            // The mouse already opened it by being here: a click must not close it.
            const byMouse = (e.nativeEvent as PointerEvent).pointerType === "mouse";
            if (byMouse || !open) show();
            else setOpen(false);
          }}
          onFocus={(e) => e.currentTarget.matches(":focus-visible") && show()}
          {...mouse}
          // The icon is small, but the area that answers to a finger is not.
          className={`relative inline-grid size-6 shrink-0 place-items-center rounded-full align-middle text-ink-2 after:absolute after:-inset-1.5 hover:text-ink ${className}`}
        >
          <Info className="size-4" aria-hidden="true" />
        </button>
      </Popover.Anchor>
      <span id={id} hidden>
        {text}
      </span>
      <Popover.Portal>
        <Popover.Content
          aria-label={name}
          side="top"
          sideOffset={6}
          collisionPadding={12}
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          onInteractOutside={(e) => {
            if (button.current?.contains(e.target as Node)) e.preventDefault();
          }}
          {...mouse}
          className="z-50 max-w-72 rounded-md border border-rule-strong bg-sheet px-3 py-2 text-sm text-ink shadow-md"
        >
          {text}
          <Popover.Arrow className="fill-rule-strong" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

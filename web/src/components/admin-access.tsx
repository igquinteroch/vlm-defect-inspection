"use client";

import { type FormEvent, useId, useState } from "react";

import { useDataMode } from "@/lib/data-mode";

import { Button, inputClass, Notice } from "./ui";

/** Asks for the administration token where a visitor of the public demo cannot go on. */
export function AdminAccess({ title, children }: { title: string; children: string }) {
  const { signIn } = useDataMode();
  const id = useId();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signIn(token.trim());
    } catch (reason) {
      setError((reason as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="rounded-md border border-rule-strong bg-sheet p-4 sm:p-5">
      <h2 className="font-semibold">{title}</h2>
      <p className="mt-1 max-w-2xl text-sm text-ink-2">{children}</p>
      <label htmlFor={id} className="mt-4 mb-1.5 block font-medium">
        Administration token
      </label>
      <div className="flex max-w-xl flex-wrap gap-3">
        <input
          id={id}
          type="password"
          required
          autoComplete="off"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          className={`${inputClass} min-w-0 flex-1 basis-56 font-mono`}
        />
        <Button type="submit" disabled={busy}>
          {busy ? "Checking…" : "Unlock"}
        </Button>
      </div>
      <p className="mt-2 text-sm text-ink-2">It is kept only in this tab until you close it.</p>
      {error && (
        <div className="mt-3">
          <Notice tone="error" title={error} />
        </div>
      )}
    </form>
  );
}

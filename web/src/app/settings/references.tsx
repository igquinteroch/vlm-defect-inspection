"use client";

import { useId, useState } from "react";

import { Button, Notice, Sheet } from "@/components/ui";
import { addReference, deleteReference } from "@/lib/api/live";
import type { ProductLine } from "@/lib/api/types";

const MAX_REFERENCES = 5;

export function References({
  line,
  readOnly,
  onChange,
}: {
  line: ProductLine;
  readOnly: boolean;
  onChange: (line: ProductLine) => void;
}) {
  const inputId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  async function run(action: () => Promise<ProductLine>) {
    setBusy(true);
    setError(null);
    try {
      onChange(await action());
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
      setRemoving(null);
    }
  }

  const remove = (reference: string) =>
    run(async () => {
      await deleteReference(line.id, reference);
      return { ...line, references: line.references.filter((r) => r.id !== reference) };
    });

  return (
    <Sheet
      title="Reference photos"
      note={`Good boards that Claude sees with every inspection. Up to ${MAX_REFERENCES}; each one adds cost.`}
    >
      {line.references.length === 0 && (
        <p className="text-ink-2">
          No reference photos. The line cannot compare with good boards until it has one.
        </p>
      )}
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {line.references.map((r, i) => (
          <li key={r.id} className="rounded-md border p-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={r.url}
              alt={`Good ${line.name} board, reference ${i + 1}`}
              className="aspect-[4/3] w-full rounded-sm bg-[#1c2421] object-contain"
            />
            <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 px-1 pt-2">
              <span className="text-sm">Reference {i + 1}</span>
              {!readOnly &&
                (removing === r.id ? (
                  <span className="flex gap-2">
                    <Button variant="danger" disabled={busy} onClick={() => void remove(r.id)}>
                      Delete photo
                    </Button>
                    <Button variant="secondary" disabled={busy} onClick={() => setRemoving(null)}>
                      Keep
                    </Button>
                  </span>
                ) : (
                  <button
                    type="button"
                    aria-label={`Delete reference ${i + 1}`}
                    onClick={() => setRemoving(r.id)}
                    className="min-h-11 px-2 text-sm text-defect underline underline-offset-2"
                  >
                    Delete
                  </button>
                ))}
            </div>
          </li>
        ))}
      </ul>
      {error && (
        <div className="mt-4">
          <Notice tone="error" title={error} />
        </div>
      )}
      {!readOnly && line.references.length < MAX_REFERENCES && (
        <div className="mt-5">
          <label htmlFor={inputId} className="mb-1.5 block font-medium">
            Add a photo of a good board
          </label>
          <input
            id={inputId}
            type="file"
            accept="image/jpeg,image/png"
            disabled={busy}
            onChange={(e) => {
              const photo = e.target.files?.[0];
              e.target.value = "";
              if (photo) void run(() => addReference(line.id, photo));
            }}
            className="max-w-full text-sm file:mr-3 file:min-h-11 file:rounded-md file:border file:border-solid file:border-rule-strong file:bg-sheet file:px-4"
          />
        </div>
      )}
    </Sheet>
  );
}

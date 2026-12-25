"use client";

import { Upload } from "lucide-react";
import { type DragEvent, useId, useState } from "react";

import { InspectionDetail } from "@/components/inspection-detail";
import { Button, Notice, Sheet } from "@/components/ui";
import { VerdictBadge } from "@/components/verdict";
import type { ProductLine } from "@/lib/api/types";
import { useDataMode } from "@/lib/data-mode";
import { formatCost } from "@/lib/format";

import { type Item, MAX_BOARDS, problemWith, useBatch } from "./use-batch";

const STATE = { queued: "Waiting", running: "Inspecting…", error: "Not sent" };

function BoardRow({ item, open, onOpen }: { item: Item; open: boolean; onOpen: () => void }) {
  const name = <span className="min-w-0 flex-1 font-mono text-sm break-all">{item.ref}</span>;
  if (!item.inspection || item.state !== "done") {
    return (
      <div className="flex items-center gap-3 p-3">
        {name}
        <span className={`text-sm ${item.state === "error" ? "text-defect" : "text-ink-2"}`}>
          {STATE[item.state as keyof typeof STATE]}
          {item.error && <span className="block">{item.error}</span>}
        </span>
      </div>
    );
  }
  return (
    <button
      type="button"
      aria-pressed={open}
      onClick={onOpen}
      className="flex w-full items-center gap-3 border-l-[3px] border-transparent p-3 text-left hover:bg-well aria-pressed:border-action aria-pressed:bg-well"
    >
      {name}
      <VerdictBadge verdict={item.inspection.verdict} />
    </button>
  );
}

/** Before choosing a photo: what happens to it, and how many the visitor can send. */
function VisitorNotice({ left }: { left: number }) {
  const { access } = useDataMode();
  const days = access?.visitor_retention_days;
  return (
    <Notice title="Do not upload private images">
      <p>
        This is a public demo. Your photos and their results are deleted after {days} days and are
        not listed anywhere, but anyone with the link to a result can open it. Photos are sent to
        Claude for analysis.
      </p>
      <p className="mt-2 font-medium text-ink">
        {left > 0
          ? `You can inspect ${left} more ${left === 1 ? "board" : "boards"} today.`
          : "No live inspections left today. Come back tomorrow, or keep exploring the demo data."}
      </p>
    </Notice>
  );
}

function PreparingNotice() {
  return (
    <div role="status">
      <Notice title="Preparing the analysis…">
        The backend was asleep and is loading its models. This can take a minute or two. You can
        already choose and send your photos: the first result waits until it is ready.
      </Notice>
    </div>
  );
}

export function LiveInspect({
  line,
  onBusy,
}: {
  line: ProductLine;
  onBusy: (busy: boolean) => void;
}) {
  const { access, refreshAccess, preparing } = useDataMode();
  const batch = useBatch(line.id, onBusy, refreshAccess);
  const left = access?.remaining_today ?? null; // null: no limit
  const most = Math.min(MAX_BOARDS, left ?? MAX_BOARDS);
  const [files, setFiles] = useState<File[]>([]);
  const [rejected, setRejected] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputId = useId();

  const choose = (list: FileList | null) => {
    const all = [...(list ?? [])];
    const good = all.filter((f) => !problemWith(f));
    const problems = all.flatMap((f) => (problemWith(f) ? [`${f.name}: ${problemWith(f)}`] : []));
    if (good.length > most) {
      const reason =
        most < MAX_BOARDS ? "over today's limit" : `a batch has ${MAX_BOARDS} boards at most`;
      problems.push(`${good.length - most} left out: ${reason}`);
    }
    setFiles(good.slice(0, most));
    setRejected(problems);
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    choose(e.dataTransfer.files);
  };

  const { items, running, unfinished } = batch;
  const done = items.filter((i) => i.state === "done");
  const results = done.flatMap((i) => (i.inspection ? [i.inspection] : []));
  const cost = results.reduce((sum, i) => sum + i.cost_usd, 0);
  const shown = items.find((i) => i.ref === selected)?.inspection ?? results.at(0);

  if (access === null) return <p className="py-10 text-ink-2">Loading…</p>;
  if (items.length === 0) {
    return (
      <div className="max-w-2xl space-y-4">
        {preparing && <PreparingNotice />}
        {line.mode === "vlm_fewshot" && line.references.length === 0 && (
          <Notice tone="error" title="This line has no reference photos">
            Add at least one in Settings before inspecting.
          </Notice>
        )}
        {left !== null && <VisitorNotice left={left} />}
        {left !== 0 && (
          <label
            htmlFor={inputId}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={drop}
            className={`flex flex-col items-center rounded-md border-2 border-dashed px-6 py-12 text-center has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[#1b64be] ${
              dragging ? "border-action bg-ok-bg" : "border-rule-strong bg-sheet hover:bg-well"
            }`}
          >
            <Upload className="mb-3 size-7 text-action" aria-hidden="true" />
            <span className="font-medium">Choose board photos or drop them here</span>
            <span className="mt-1 text-sm text-ink-2">
              JPEG or PNG, one board per photo, up to 10 MB each
              {most > 1 && ` and ${most} at a time`}
            </span>
            <input
              id={inputId}
              type="file"
              multiple
              accept="image/jpeg,image/png"
              onChange={(e) => choose(e.target.files)}
              className="sr-only"
            />
          </label>
        )}
        {rejected.length > 0 && (
          <Notice tone="error" title="Some photos were left out">
            <ul className="list-disc pl-5">
              {rejected.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          </Notice>
        )}
        {files.length > 0 && (
          <div className="flex flex-wrap items-center gap-4">
            <Button onClick={() => void batch.start(files)}>
              {files.length === 1 ? "Inspect 1 board" : `Inspect ${files.length} boards`}
            </Button>
            <p className="text-sm text-ink-2">
              {files.length === 1
                ? files[0]?.name
                : "They are sent one by one. Keep this page open."}
            </p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,21rem)_minmax(0,1fr)]">
      <Sheet title={items.length === 1 ? "Board" : "Batch"}>
        <p role="status" className="font-medium">
          {done.length} of {items.length} inspected
        </p>
        <progress
          aria-label="Boards inspected"
          max={items.length}
          value={done.length}
          className="mt-2 h-2 w-full overflow-hidden rounded-sm accent-action"
        />
        <p className="mt-1 text-sm text-ink-2">Cost so far: {formatCost(cost)}</p>
        {batch.error && (
          <div className="mt-3">
            <Notice tone="error" title="The batch could not start">
              {batch.error}
            </Notice>
          </div>
        )}
        <div className="mt-4 flex flex-wrap gap-3">
          {running ? (
            items.length > 1 && (
              <Button variant="secondary" onClick={batch.stop}>
                Stop after this board
              </Button>
            )
          ) : (
            <>
              {unfinished.length > 0 && (
                <Button onClick={() => void batch.resume()}>
                  {unfinished.length === 1
                    ? "Send 1 board again"
                    : `Send ${unfinished.length} remaining boards`}
                </Button>
              )}
              <Button
                variant="secondary"
                onClick={() => {
                  batch.clear();
                  setFiles([]);
                  setRejected([]);
                  setSelected(null);
                }}
              >
                Inspect other boards
              </Button>
            </>
          )}
        </div>
        <ul className="-mx-4 mt-5 -mb-4 divide-y border-t sm:-mx-5 sm:-mb-5">
          {items.map((item) => (
            <li key={item.ref}>
              <BoardRow
                item={item}
                open={item.inspection !== undefined && item.inspection.id === shown?.id}
                onOpen={() => setSelected(item.ref)}
              />
            </li>
          ))}
        </ul>
      </Sheet>
      {shown ? (
        <InspectionDetail inspection={shown} />
      ) : preparing ? (
        <PreparingNotice />
      ) : (
        <p className="py-10 text-ink-2">The first result will appear here in a few seconds.</p>
      )}
    </div>
  );
}

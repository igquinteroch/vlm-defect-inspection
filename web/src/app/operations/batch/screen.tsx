"use client";

import { Upload } from "lucide-react";
import Link from "next/link";
import { type DragEvent, useCallback, useId, useState } from "react";

import { InspectionDetail } from "@/components/inspection-detail";
import { LinePicker } from "@/components/line-picker";
import { QueryState } from "@/components/query-state";
import { Button, Notice, PageHeader, Sheet } from "@/components/ui";
import { VerdictBadge } from "@/components/verdict";
import type { ProductLine } from "@/lib/api/types";
import { type Item, MAX_BOARDS, problemWith, useBatch } from "@/lib/batch";
import { useDataMode } from "@/lib/data-mode";
import { errorText } from "@/lib/errors";
import { formatCost } from "@/lib/format";
import { usePreferences } from "@/lib/preferences";
import { useQuery } from "@/lib/use-query";

function BoardRow({ item, open, onOpen }: { item: Item; open: boolean; onOpen: () => void }) {
  const { t } = usePreferences();
  const name = <span className="min-w-0 flex-1 font-mono text-sm break-all">{item.ref}</span>;
  if (!item.inspection || item.state !== "done") {
    return (
      <div className="flex items-center gap-3 p-3">
        {name}
        <span className={`text-sm ${item.state === "error" ? "text-defect" : "text-ink-2"}`}>
          {item.state === "queued"
            ? t("Waiting", "En espera")
            : item.state === "running"
              ? t("Inspecting…", "Inspeccionando…")
              : t("Not sent", "No enviada")}
          {item.error && <span className="block">{errorText(item.error, t)}</span>}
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

/** Many boards in a row. Only with the administration token: each one is a paid inspection. */
export function BatchScreen() {
  const { t } = usePreferences();
  const { mode, source } = useDataMode();
  const lines = useQuery(useCallback(() => source.lines(), [source]));
  const [chosen, setLine] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (mode === "demo") {
    return (
      <Notice
        title={t("This needs the administration token", "Esto necesita el token de administración")}
      >
        {t("To inspect one photo of your own, use", "Para inspeccionar una foto tuya, usa")}{" "}
        <Link href="/" className="underline underline-offset-2">
          {t("Try it", "Pruébalo")}
        </Link>
        .
      </Notice>
    );
  }
  return (
    <>
      <PageHeader title={t("Upload a batch", "Subir un lote")}>
        {t(
          `Up to ${MAX_BOARDS} photos of the same model of board, sent one by one.`,
          `Hasta ${MAX_BOARDS} fotos del mismo modelo de placa, enviadas una por una.`,
        )}
      </PageHeader>
      <QueryState query={lines}>
        {(all) => {
          const active = all.filter((l) => l.active);
          const line = active.find((l) => l.id === chosen) ?? active[0];
          if (!line)
            return (
              <p>
                {t(
                  "No product line is active. Turn one on in Settings.",
                  "No hay ninguna línea activa. Activa una en Configuración.",
                )}
              </p>
            );
          return (
            <div className="space-y-6">
              <LinePicker
                lines={active.map((l) => l.id)}
                value={line.id}
                onChange={setLine}
                disabled={busy}
              />
              <Batch key={line.id} line={line} onBusy={setBusy} />
            </div>
          );
        }}
      </QueryState>
    </>
  );
}

function Batch({ line, onBusy }: { line: ProductLine; onBusy: (busy: boolean) => void }) {
  const { t } = usePreferences();
  const batch = useBatch(line.id, onBusy);
  const [files, setFiles] = useState<File[]>([]);
  const [rejected, setRejected] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputId = useId();

  const choose = (list: FileList | null) => {
    const all = [...(list ?? [])];
    const good = all.filter((f) => !problemWith(f));
    const problems = all.flatMap((f) => (problemWith(f) ? [`${f.name}: ${problemWith(f)}`] : []));
    if (good.length > MAX_BOARDS) {
      problems.push(
        `${good.length - MAX_BOARDS} left out: a batch has ${MAX_BOARDS} boards at most`,
      );
    }
    setFiles(good.slice(0, MAX_BOARDS));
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

  if (items.length === 0) {
    return (
      <div className="max-w-2xl space-y-4">
        {line.mode === "vlm_fewshot" && line.references.length === 0 && (
          <Notice
            tone="error"
            title={t(
              "This line has no reference photos",
              "Esta línea no tiene fotos de referencia",
            )}
          >
            {t(
              "Add at least one in Settings before inspecting.",
              "Agrega al menos una en Configuración antes de inspeccionar.",
            )}
          </Notice>
        )}
        <label
          htmlFor={inputId}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={drop}
          className={`flex flex-col items-center rounded-md border-2 border-dashed px-6 py-12 text-center has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus ${
            dragging ? "border-action bg-ok-bg" : "border-rule-strong bg-sheet hover:bg-well"
          }`}
        >
          <Upload className="mb-3 size-7 text-action" aria-hidden="true" />
          <span className="font-medium">
            {t("Choose board photos or drop them here", "Elige fotos de placas o arrástralas aquí")}
          </span>
          <span className="mt-1 text-sm text-ink-2">
            {t(
              "JPEG or PNG, one board per photo, up to 10 MB each",
              "JPEG o PNG, una placa por foto, hasta 10 MB cada una",
            )}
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
        {rejected.length > 0 && (
          <Notice
            tone="error"
            title={t("Some photos were left out", "Algunas fotos se quedaron fuera")}
          >
            <ul className="list-disc pl-5">
              {rejected.map((text) => (
                <li key={text}>{errorText(text, t)}</li>
              ))}
            </ul>
          </Notice>
        )}
        {files.length > 0 && (
          <div className="flex flex-wrap items-center gap-4">
            <Button onClick={() => void batch.start(files)}>
              {files.length === 1
                ? t("Inspect 1 board", "Inspeccionar 1 placa")
                : t(`Inspect ${files.length} boards`, `Inspeccionar ${files.length} placas`)}
            </Button>
            <p className="text-sm text-ink-2">
              {files.length === 1
                ? files[0]?.name
                : t(
                    "They are sent one by one. Keep this page open.",
                    "Se envían una por una. Mantén esta página abierta.",
                  )}
            </p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,21rem)_minmax(0,1fr)]">
      <Sheet title={items.length === 1 ? t("Board", "Placa") : t("Batch", "Lote")}>
        <p role="status" className="font-medium">
          {t(
            `${done.length} of ${items.length} inspected`,
            `${done.length} de ${items.length} inspeccionadas`,
          )}
        </p>
        <progress
          aria-label={t("Boards inspected", "Placas inspeccionadas")}
          max={items.length}
          value={done.length}
          className="mt-2 h-2 w-full overflow-hidden rounded-sm accent-action"
        />
        <p className="mt-1 text-sm text-ink-2">
          {t("Cost so far:", "Costo hasta ahora:")} {formatCost(cost)}
        </p>
        {batch.error && (
          <div className="mt-3">
            <Notice
              tone="error"
              title={t("The batch could not start", "No se pudo iniciar el lote")}
            >
              {errorText(batch.error, t)}
            </Notice>
          </div>
        )}
        <div className="mt-4 flex flex-wrap gap-3">
          {running ? (
            items.length > 1 && (
              <Button variant="secondary" onClick={batch.stop}>
                {t("Stop after this board", "Parar después de esta placa")}
              </Button>
            )
          ) : (
            <>
              {unfinished.length > 0 && (
                <Button onClick={() => void batch.resume()}>
                  {unfinished.length === 1
                    ? t("Send 1 board again", "Reenviar 1 placa")
                    : t(
                        `Send ${unfinished.length} remaining boards`,
                        `Enviar las ${unfinished.length} placas restantes`,
                      )}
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
                {t("Inspect other boards", "Inspeccionar otras placas")}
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
      ) : (
        <p className="py-10 text-ink-2">
          {t(
            "The first result will appear here in a few seconds.",
            "El primer resultado aparecerá aquí en unos segundos.",
          )}
        </p>
      )}
    </div>
  );
}

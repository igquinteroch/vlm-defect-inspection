import createClient from "openapi-fetch";

import type { paths } from "./schema";
import type {
  Access,
  DataSource,
  Health,
  Inspection,
  ProductLine,
  ProductLineUpdate,
  WarmUp,
} from "./types";

/** Empty when the site was built without a backend: then only the demo is available. */
export const API_URL = (
  process.env.NEXT_PUBLIC_API_URL ??
  (process.env.NODE_ENV === "development" ? "http://localhost:8000" : "")
).replace(/\/$/, "");

const PAGE_LIMIT = 200;

const client = createClient<paths>({ baseUrl: API_URL });

/** In a public demo, visitors have no token and can do less. See GET /access. */
let adminToken: string | null = null;
export const setAdminToken = (token: string | null) => {
  adminToken = token;
};
client.use({
  onRequest({ request }) {
    if (adminToken) request.headers.set("Authorization", `Bearer ${adminToken}`);
    return request;
  },
});

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** The API sends a sentence, or a list of field errors when the request is not valid. */
function errorMessage(error: unknown): string {
  const detail = (error as { detail?: unknown } | undefined)?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && detail.length > 0) {
    return detail.map((d: { msg?: string }) => d.msg ?? "Invalid value").join(". ");
  }
  return "The live system returned an error.";
}

type Result<T> = { data?: T; error?: unknown; response: Response };

async function send<T>(request: Promise<Result<T>>): Promise<T> {
  let result: Result<T>;
  try {
    result = await request;
  } catch {
    throw new ApiError("The live system did not respond.", 0);
  }
  if (!result.response.ok) throw new ApiError(errorMessage(result.error), result.response.status);
  return result.data as T;
}

const absolute = (path: string) => `${API_URL}${path}`;

const withImages = (i: Inspection): Inspection => ({
  ...i,
  image_url: absolute(i.image_url),
  heatmap_url: i.heatmap_url && absolute(i.heatmap_url),
});

const withReferences = (line: ProductLine): ProductLine => ({
  ...line,
  references: line.references.map((r) => ({ ...r, url: absolute(r.url) })),
});

/** Query for one line; without it the API answers for all of them. */
const only = (line: string | null): { product_line_id?: string } =>
  line ? { product_line_id: line } : {};

export async function checkHealth(timeoutMs: number): Promise<Health | null> {
  if (!API_URL) return null;
  try {
    const { data } = await client.GET("/health", { signal: AbortSignal.timeout(timeoutMs) });
    return data?.status === "ok" ? data : null;
  } catch {
    return null;
  }
}

export const fetchAccess = (): Promise<Access> => send(client.GET("/api/v1/access"));

/** Loads the models before the first photo. Answers when they are ready: a minute or more if the
 * backend was asleep. */
export const warmUp = (): Promise<WarmUp> => send(client.POST("/api/v1/warmup"));

export const liveSource: DataSource = {
  async lines() {
    return (await send(client.GET("/api/v1/product-lines"))).map(withReferences);
  },
  async metrics(line) {
    const params = { query: only(line) };
    const [summary, defect_types, trend] = await Promise.all([
      send(client.GET("/api/v1/metrics/summary", { params })),
      send(client.GET("/api/v1/metrics/defect-types", { params })),
      send(client.GET("/api/v1/metrics/trend", { params })),
    ]);
    return { summary, defect_types, trend };
  },
  async csv(line) {
    const params = { query: only(line) };
    const path = "/api/v1/inspections/export.csv";
    return (await send(client.GET(path, { params, parseAs: "blob" }))) as Blob;
  },
  async pending(line) {
    const params = { query: { ...only(line), limit: PAGE_LIMIT } };
    const page = await send(client.GET("/api/v1/reviews/pending", { params }));
    return { ...page, items: page.items.map(withImages) };
  },
  async reviewed(line) {
    const params = {
      query: { ...only(line), review_status: "reviewed" as const, limit: PAGE_LIMIT },
    };
    const page = await send(client.GET("/api/v1/inspections", { params }));
    return { ...page, items: page.items.map(withImages) };
  },
  async inspection(id) {
    const params = { path: { inspection_id: id } };
    return withImages(await send(client.GET("/api/v1/inspections/{inspection_id}", { params })));
  },
  async review(id, body) {
    const params = { path: { inspection_id: id } };
    const path = "/api/v1/inspections/{inspection_id}/review";
    return withImages(await send(client.POST(path, { params, body })));
  },
};

function form(fields: Record<string, string | Blob>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.append(name, value);
  return data;
}

export async function createBatch(line: string, name: string, boards: number): Promise<string> {
  const body = { product_line_id: line, name, expected_boards: boards };
  return (await send(client.POST("/api/v1/batches", { body }))).id;
}

export async function inspectBoard(
  photo: File,
  line: string,
  batch?: { id: string; boardRef: string },
): Promise<Inspection> {
  const fields: Record<string, string | Blob> = { image: photo, product_line_id: line };
  if (batch) {
    fields.batch_id = batch.id;
    fields.board_ref = batch.boardRef;
  } else {
    fields.board_ref = photo.name;
  }
  return withImages(
    await send(
      client.POST("/api/v1/inspections", {
        body: fields as never, // multipart: the generated type describes the parts as strings
        bodySerializer: () => form(fields),
      }),
    ),
  );
}

export async function retryInspection(id: string): Promise<Inspection> {
  const params = { path: { inspection_id: id } };
  return withImages(
    await send(client.POST("/api/v1/inspections/{inspection_id}/retry", { params })),
  );
}

/** Answers when the heatmap is ready: a second, or over a minute if the backend was asleep. */
export async function makeHeatmap(id: string): Promise<Inspection> {
  const params = { path: { inspection_id: id } };
  const path = "/api/v1/inspections/{inspection_id}/heatmap";
  return withImages(await send(client.POST(path, { params })));
}

export async function updateLine(id: string, body: ProductLineUpdate): Promise<ProductLine> {
  const params = { path: { product_line_id: id } };
  return withReferences(
    await send(client.PATCH("/api/v1/product-lines/{product_line_id}", { params, body })),
  );
}

export async function addReference(id: string, photo: File): Promise<ProductLine> {
  const params = { path: { product_line_id: id } };
  return withReferences(
    await send(
      client.POST("/api/v1/product-lines/{product_line_id}/references", {
        params,
        body: {} as never,
        bodySerializer: () => form({ image: photo }),
      }),
    ),
  );
}

export async function deleteReference(id: string, reference: string): Promise<void> {
  const params = { path: { product_line_id: id, reference_id: reference } };
  await send(
    client.DELETE("/api/v1/product-lines/{product_line_id}/references/{reference_id}", { params }),
  );
}

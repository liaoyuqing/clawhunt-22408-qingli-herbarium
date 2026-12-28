import type {
  ApproveReceipt,
  Filters,
  ListResponse,
  Role,
  Specimen,
  SpecimenFields,
} from "./types";

export class ApiError extends Error {
  status: number;
  code: string;
  payload: Record<string, unknown>;

  constructor(status: number, code: string, message: string, payload: Record<string, unknown>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.payload = payload;
  }
}

export class NetworkError extends Error {
  constructor(message = "网络不可用") {
    super(message);
    this.name = "NetworkError";
  }
}

function authHeaders(key: string, extra?: Record<string, string>): Record<string, string> {
  return { "X-Reviewer-Key": key, ...(extra ?? {}) };
}

async function raw(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(path, init);
  } catch {
    throw new NetworkError();
  }
}

async function parseError(res: Response): Promise<ApiError> {
  let payload: Record<string, unknown> = {};
  try {
    payload = (await res.json()) as Record<string, unknown>;
  } catch {
    payload = {};
  }
  const code = typeof payload.code === "string" ? payload.code : "HTTP_ERROR";
  const message = typeof payload.message === "string" ? payload.message : `请求失败（${res.status}）`;
  return new ApiError(res.status, code, message, payload);
}

export async function listSpecimens(key: string, filters: Filters, page: number): Promise<ListResponse> {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.family) params.set("family", filters.family);
  if (filters.collector) params.set("collector", filters.collector);
  params.set("page", String(page));
  const res = await raw(`/api/v1/specimens?${params.toString()}`, {
    method: "GET",
    headers: authHeaders(key),
  });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as ListResponse;
}

export async function getSpecimen(key: string, id: number): Promise<Specimen> {
  const res = await raw(`/api/v1/specimens/${id}`, { method: "GET", headers: authHeaders(key) });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as Specimen;
}

export async function saveDraft(key: string, id: number, fields: SpecimenFields): Promise<Specimen> {
  const res = await raw(`/api/v1/specimens/${id}/draft`, {
    method: "PUT",
    headers: authHeaders(key, { "Content-Type": "application/json" }),
    body: JSON.stringify(fields),
  });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as Specimen;
}

export async function approveSpecimen(key: string, id: number): Promise<ApproveReceipt> {
  const res = await raw(`/api/v1/specimens/${id}/approve`, {
    method: "POST",
    headers: authHeaders(key, { "Content-Type": "application/json" }),
    body: JSON.stringify({}),
  });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as ApproveReceipt;
}

export async function getMe(key: string): Promise<{ id: number; name: string; role: Role }> {
  const res = await raw("/api/v1/me", { method: "GET", headers: authHeaders(key) });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as { id: number; name: string; role: Role };
}

export function imageUrl(id: number): string {
  return `/api/v1/specimens/${id}/image`;
}

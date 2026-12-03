/**
 * API client for NOX Guard.
 * Communicates with the secure backend. Never stores provider secrets.
 * All secrets live on the server; the mobile app only holds a user session token.
 */

import { API_BASE_URL } from "@nox-guard/shared";

const API = API_BASE_URL;

type Json = Record<string, unknown>;

async function request(
  path: string,
  { method = "GET", body, headers }: { method?: string; body?: unknown; headers?: Json } = {}
): Promise<Response> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res;
}

async function json<T>(res: Response): Promise<T> {
  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    return (await res.json()) as T;
  }
  const text = await res.text();
  throw new Error(text || `Request failed with status ${res.status}`);
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
    this.name = "ApiError";
  }
}

async function toApiError(res: Response, fallback: string): Promise<ApiError> {
  try {
    const body = (await json<{ error?: string }>(res)) as { error?: string };
    return new ApiError(body.error || fallback, res.status);
  } catch {
    return new ApiError(fallback, res.status);
  }
}

export const api = {
  async get<T>(path: string, headers?: Json): Promise<T> {
    const res = await request(path, { method: "GET", headers });
    if (!res.ok) throw await toApiError(res, `GET ${path} failed`);
    return json<T>(res);
  },

  async post<T>(path: string, body?: unknown, headers?: Json): Promise<T> {
    const res = await request(path, { method: "POST", body, headers });
    if (!res.ok) throw await toApiError(res, `POST ${path} failed`);
    return json<T>(res);
  },

  async put<T>(path: string, body?: unknown, headers?: Json): Promise<T> {
    const res = await request(path, { method: "PUT", body, headers });
    if (!res.ok) throw await toApiError(res, `PUT ${path} failed`);
    return json<T>(res);
  },

  async patch<T>(path: string, body?: unknown, headers?: Json): Promise<T> {
    const res = await request(path, { method: "PATCH", body, headers });
    if (!res.ok) throw await toApiError(res, `PATCH ${path} failed`);
    return json<T>(res);
  },

  async del<T>(path: string, headers?: Json): Promise<T> {
    const res = await request(path, { method: "DELETE", headers });
    if (!res.ok) throw await toApiError(res, `DELETE ${path} failed`);
    return json<T>(res);
  },

  async postForm(path: string, formData: FormData): Promise<unknown> {
    const res = await fetch(`${API}${path}`, {
      method: "POST",
      body: formData,
    });
    if (!res.ok) throw new Error(`POST ${path} failed`);
    return res.json();
  },
};

export interface SecurityEventSummary {
  id: string;
  type: string;
  timestamp: string;
  photoCaptured: boolean;
  locationCaptured: boolean;
  emailSent: boolean;
  backedUp: boolean;
}

export interface UploadEvidenceResult {
  evidenceId: string;
  cloudKey: string;
  signedUrl: string;
  expiresAt: string;
}

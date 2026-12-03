/**
 * Salesperson API client (Phase 2).
 *
 * Every call carries the session token. The backend enforces the SALESPERSON
 * role and scopes results to the caller; this client never sends a
 * salespersonId.
 */

import { api } from "@/services/api";
import type {
  CreateRegistrationInput,
  CustomerRegistration,
  RegistrationStatus,
} from "@nox-guard/shared";

export interface SalespersonStats {
  total: number;
  submitted: number;
  waitingForActivation: number;
  activated: number;
  rejected: number;
}

export interface ListRegistrationsParams {
  page?: number;
  limit?: number;
  search?: string;
  status?: RegistrationStatus;
}

function authHeader(token: string) {
  return { Authorization: `Bearer ${token}` };
}

function queryString(params: Record<string, string | number | undefined>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === "") continue;
    parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  }
  return parts.length ? `?${parts.join("&")}` : "";
}

export const salespersonApi = {
  create(
    token: string,
    input: CreateRegistrationInput
  ): Promise<{ registration: CustomerRegistration }> {
    return api.post<{ registration: CustomerRegistration }>(
      "/api/salesperson/registrations",
      input,
      authHeader(token)
    );
  },

  list(
    token: string,
    params: ListRegistrationsParams = {}
  ): Promise<{
    registrations: CustomerRegistration[];
    total: number;
    page: number;
    limit: number;
  }> {
    return api.get<{
      registrations: CustomerRegistration[];
      total: number;
      page: number;
      limit: number;
    }>(
      `/api/salesperson/registrations${queryString({
        page: params.page,
        limit: params.limit,
        search: params.search,
        status: params.status,
      })}`,
      authHeader(token)
    );
  },

  get(
    token: string,
    id: string
  ): Promise<{ registration: CustomerRegistration }> {
    return api.get<{ registration: CustomerRegistration }>(
      `/api/salesperson/registrations/${encodeURIComponent(id)}`,
      authHeader(token)
    );
  },

  stats(token: string): Promise<{ stats: SalespersonStats }> {
    return api.get<{ stats: SalespersonStats }>(
      "/api/salesperson/registrations/stats",
      authHeader(token)
    );
  },
};

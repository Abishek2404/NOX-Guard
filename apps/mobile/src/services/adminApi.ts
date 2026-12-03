/**
 * Super-admin API client. Every call carries the session token; the backend
 * enforces that the caller has the SUPER_ADMIN role.
 */

import { api } from "@/services/api";
import type { SessionUser } from "@/types/auth";
import type {
  ActivationAdminDetail,
  ActivationSettings,
  CustomerRegistration,
  PlatformReport,
  RegistrationStatus,
  SmsDeliveryStatus,
  UpdateActivationSettingsInput,
} from "@nox-guard/shared";

export interface AuditLogEntry {
  id: string;
  actorId?: string | null;
  actorRole?: string | null;
  actorEmail?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  result: string;
  metadata?: unknown;
  ipAddress?: string | null;
  createdAt: string;
}

export interface AuditLogListResponse {
  logs: AuditLogEntry[];
  total: number;
  page: number;
  limit: number;
}

export interface CreateUserInput {
  email: string;
  password: string;
  name?: string;
  role: "SUPER_ADMIN" | "SALESPERSON" | "CUSTOMER";
  phone?: string;
  shopName?: string;
}

export interface IssuedActivationResponse {
  registrationId: string;
  activationId: string;
  expiresAt: string;
  deliveryStatus: SmsDeliveryStatus;
  rawActivationIdReturnedOnce?: boolean;
}

export interface ListAdminRegistrationsParams {
  page?: number;
  limit?: number;
  search?: string;
  status?: RegistrationStatus;
}

export interface ListAdminUsersParams {
  page?: number;
  limit?: number;
  role?: "SUPER_ADMIN" | "SALESPERSON" | "CUSTOMER";
  status?: "ACTIVE" | "SUSPENDED";
  search?: string;
}

export interface ListAdminUsersResponse {
  users: SessionUser[];
  total: number;
  page: number;
  limit: number;
}

export interface ResetPasswordInput {
  password: string;
  reason: string;
}

export interface PlatformReportParams {
  from?: string;
  to?: string;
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

export const adminApi = {
  listUsers(
    token: string,
    params: ListAdminUsersParams = {}
  ): Promise<ListAdminUsersResponse> {
    return api.get<ListAdminUsersResponse>(
      `/api/admin/users${queryString({
        page: params.page,
        limit: params.limit,
        role: params.role,
        status: params.status,
        search: params.search,
      })}`,
      authHeader(token)
    );
  },

  getUser(
    token: string,
    id: string
  ): Promise<{ user: SessionUser }> {
    return api.get<{ user: SessionUser }>(
      `/api/admin/users/${encodeURIComponent(id)}`,
      authHeader(token)
    );
  },

  resetPassword(
    token: string,
    id: string,
    input: ResetPasswordInput
  ): Promise<{ user: SessionUser }> {
    return api.post<{ user: SessionUser }>(
      `/api/admin/users/${encodeURIComponent(id)}/reset-password`,
      input,
      authHeader(token)
    );
  },

  createUser(
    token: string,
    input: CreateUserInput
  ): Promise<{ user: SessionUser }> {
    return api.post<{ user: SessionUser }>(
      "/api/admin/users",
      input,
      authHeader(token)
    );
  },

  auditLogs(
    token: string
  ): Promise<{ logs: AuditLogEntry[]; total: number }> {
    return api.get<{ logs: AuditLogEntry[]; total: number }>(
      "/api/admin/audit-logs",
      authHeader(token)
    );
  },

  auditLogsWithFilters(
    token: string,
    params: {
      page?: number;
      limit?: number;
      action?: string;
      actor?: string;
      from?: string;
      to?: string;
      result?: string;
    } = {}
  ): Promise<AuditLogListResponse> {
    return api.get<AuditLogListResponse>(
      `/api/admin/audit-logs${queryString({
        page: params.page,
        limit: params.limit,
        action: params.action,
        actor: params.actor,
        from: params.from,
        to: params.to,
        result: params.result,
      })}`,
      authHeader(token)
    );
  },

  platformReport(
    token: string,
    params: PlatformReportParams = {}
  ): Promise<{ report: PlatformReport }> {
    return api.get<{ report: PlatformReport }>(
      `/api/admin/reports/platform${queryString({
        from: params.from,
        to: params.to,
      })}`,
      authHeader(token)
    );
  },

  /* ------------------------- Phase 3 activation ------------------------- */

  listRegistrations(
    token: string,
    params: ListAdminRegistrationsParams = {}
  ): Promise<{
    registrations: CustomerRegistration[];
    total: number;
    page: number;
    limit: number;
  }> {
    return api.get(
      `/api/admin/registrations${queryString({
        page: params.page,
        limit: params.limit,
        search: params.search,
        status: params.status,
      })}`,
      authHeader(token)
    );
  },

  activationSettings(token: string): Promise<{ settings: ActivationSettings }> {
    return api.get<{ settings: ActivationSettings }>(
      "/api/admin/activation/settings",
      authHeader(token)
    );
  },

  updateActivationSettings(
    token: string,
    patch: UpdateActivationSettingsInput
  ): Promise<{ settings: ActivationSettings }> {
    return api.put<{ settings: ActivationSettings }>(
      "/api/admin/activation/settings",
      patch,
      authHeader(token)
    );
  },

  pauseActivation(token: string): Promise<{ settings: ActivationSettings }> {
    return api.post<{ settings: ActivationSettings }>(
      "/api/admin/activation/pause",
      undefined,
      authHeader(token)
    );
  },

  resumeActivation(token: string): Promise<{ settings: ActivationSettings }> {
    return api.post<{ settings: ActivationSettings }>(
      "/api/admin/activation/resume",
      undefined,
      authHeader(token)
    );
  },

  approveRegistration(
    token: string,
    id: string,
    immediate = false
  ): Promise<{
    registrationId: string;
    scheduledAt: string;
    activationId: string | null;
    expiresAt: string | null;
  }> {
    return api.post(
      `/api/admin/registrations/${encodeURIComponent(id)}/approve`,
      { immediate },
      authHeader(token)
    );
  },

  rejectRegistration(
    token: string,
    id: string,
    reason: string
  ): Promise<{ ok: boolean }> {
    return api.post<{ ok: boolean }>(
      `/api/admin/registrations/${encodeURIComponent(id)}/reject`,
      { reason },
      authHeader(token)
    );
  },

  issueActivation(
    token: string,
    id: string
  ): Promise<IssuedActivationResponse> {
    return api.post<IssuedActivationResponse>(
      `/api/admin/registrations/${encodeURIComponent(id)}/issue-activation`,
      undefined,
      authHeader(token)
    );
  },

  resendActivation(
    token: string,
    id: string
  ): Promise<IssuedActivationResponse> {
    return api.post<IssuedActivationResponse>(
      `/api/admin/registrations/${encodeURIComponent(id)}/resend-activation`,
      undefined,
      authHeader(token)
    );
  },

  revokeActivation(
    token: string,
    id: string,
    reason: string
  ): Promise<{ ok: boolean }> {
    return api.post<{ ok: boolean }>(
      `/api/admin/registrations/${encodeURIComponent(id)}/revoke-activation`,
      { reason },
      authHeader(token)
    );
  },

  expireActivation(
    token: string,
    id: string
  ): Promise<{ ok: boolean }> {
    return api.post<{ ok: boolean }>(
      `/api/admin/registrations/${encodeURIComponent(id)}/expire-activation`,
      undefined,
      authHeader(token)
    );
  },

  activationDetail(
    token: string,
    id: string
  ): Promise<{ activation: ActivationAdminDetail }> {
    return api.get<{ activation: ActivationAdminDetail }>(
      `/api/admin/registrations/${encodeURIComponent(id)}/activation`,
      authHeader(token)
    );
  },

  retryDelivery(
    token: string,
    deliveryId: string
  ): Promise<IssuedActivationResponse> {
    return api.post<IssuedActivationResponse>(
      `/api/admin/sms-deliveries/${encodeURIComponent(deliveryId)}/retry`,
      undefined,
      authHeader(token)
    );
  },
};

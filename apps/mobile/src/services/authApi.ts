/**
 * Auth API client. All role decisions are made by the backend; the app only
 * stores the returned session token and profile.
 */

import { api } from "@/services/api";
import type { LoginResponse, SessionUser } from "@/types/auth";

function authHeader(token: string) {
  return { Authorization: `Bearer ${token}` };
}

export const authApi = {
  login(identifier: string, password: string): Promise<LoginResponse> {
    return api.post<LoginResponse>("/api/auth/login", { identifier, password });
  },

  me(token: string): Promise<{ user: SessionUser }> {
    return api.get<{ user: SessionUser }>("/api/auth/me", authHeader(token));
  },

  logout(token: string): Promise<{ ok: boolean }> {
    return api.post<{ ok: boolean }>("/api/auth/logout", undefined, authHeader(token));
  },
};

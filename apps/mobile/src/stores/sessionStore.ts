/**
 * Session store — role-based authentication state for the single NOX Guard app.
 *
 * The token and profile are persisted in the device keystore (SecureStore).
 * The app never infers permissions from local state; it only chooses which
 * screen to show. The backend re-checks the role on every protected request.
 */

import { create } from "zustand";
import * as SecureStore from "expo-secure-store";
import { authApi } from "@/services/authApi";
import { ApiError } from "@/services/api";
import type { SessionUser } from "@/types/auth";

const TOKEN_KEY = "nox:session_token";
const USER_KEY = "nox:session_user";

interface SessionState {
  token: string | null;
  user: SessionUser | null;
  isLoading: boolean;
  error: string | null;
  login: (identifier: string, password: string) => Promise<SessionUser>;
  logout: () => Promise<void>;
  loadSession: () => Promise<void>;
  clearError: () => void;
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "Unable to sign in. Please try again.";
}

export const useSessionStore = create<SessionState>((set, get) => ({
  token: null,
  user: null,
  isLoading: false,
  error: null,

  login: async (identifier, password) => {
    set({ isLoading: true, error: null });
    try {
      const { token, user } = await authApi.login(identifier.trim(), password);
      await SecureStore.setItemAsync(TOKEN_KEY, token);
      await SecureStore.setItemAsync(USER_KEY, JSON.stringify(user));
      set({ token, user, isLoading: false, error: null });
      return user;
    } catch (error) {
      set({ isLoading: false, error: messageOf(error) });
      throw error;
    }
  },

  logout: async () => {
    const token = get().token;
    if (token) {
      try {
        await authApi.logout(token);
      } catch {
        // Best-effort: the token is discarded locally regardless.
      }
    }
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    await SecureStore.deleteItemAsync(USER_KEY);
    set({ token: null, user: null, error: null });
  },

  loadSession: async () => {
    set({ isLoading: true });
    try {
      const [token, rawUser] = await Promise.all([
        SecureStore.getItemAsync(TOKEN_KEY),
        SecureStore.getItemAsync(USER_KEY),
      ]);

      if (!token || !rawUser) {
        set({ token: null, user: null });
        return;
      }

      let user: SessionUser | null = null;
      try {
        user = JSON.parse(rawUser) as SessionUser;
      } catch {
        user = null;
      }

      if (!user) {
        await SecureStore.deleteItemAsync(TOKEN_KEY);
        await SecureStore.deleteItemAsync(USER_KEY);
        set({ token: null, user: null });
        return;
      }

      set({ token, user });

      // Confirm the stored session with the backend. A 401/403 means the token
      // was revoked or expired, so the local session is cleared. Any other
      // failure (offline, server down) keeps the cached session so the app can
      // still open its local screens.
      try {
        const refreshed = await authApi.me(token);
        if (refreshed?.user) {
          await SecureStore.setItemAsync(USER_KEY, JSON.stringify(refreshed.user));
          set({ user: refreshed.user });
        }
      } catch (error) {
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          await SecureStore.deleteItemAsync(TOKEN_KEY);
          await SecureStore.deleteItemAsync(USER_KEY);
          set({ token: null, user: null });
        }
      }
    } finally {
      set({ isLoading: false });
    }
  },

  clearError: () => set({ error: null }),
}));

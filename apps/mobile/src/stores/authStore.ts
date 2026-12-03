/**
 * Auth store — manages user session, recipient email, and verification state.
 * Sensitive values are synced to SecureStore.
 */

import { create } from "zustand";
import { SecureStorage } from "@/services/secureStorage";
import type { AppSettings } from "@/types";

interface AuthState {
  recipientEmail: string | null;
  emailVerified: boolean;
  verificationToken: string | null;
  isLoading: boolean;
  setRecipientEmail: (email: string) => Promise<void>;
  setEmailVerified: (verified: boolean) => Promise<void>;
  setVerificationToken: (token: string | null) => Promise<void>;
  clearAuth: () => Promise<void>;
  loadFromSecureStore: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  recipientEmail: null,
  emailVerified: false,
  verificationToken: null,
  isLoading: false,

  setRecipientEmail: async (email) => {
    set({ recipientEmail: email });
    await SecureStorage.setRecipientEmail(email);
  },

  setEmailVerified: async (verified) => {
    set({ emailVerified: verified });
    await SecureStorage.setEmailVerified(verified);
  },

  setVerificationToken: async (token) => {
    set({ verificationToken: token });
    if (token) {
      await SecureStorage.setVerificationToken(token, "");
    } else {
      await SecureStorage.clearVerification();
    }
  },

  clearAuth: async () => {
    set({ recipientEmail: null, emailVerified: false, verificationToken: null });
    await SecureStorage.clearVerification();
  },

  loadFromSecureStore: async () => {
    set({ isLoading: true });
    try {
      const [email, verified] = await Promise.all([
        SecureStorage.getRecipientEmail(),
        SecureStorage.isEmailVerified(),
      ]);
      set({ recipientEmail: email, emailVerified: verified });
    } finally {
      set({ isLoading: false });
    }
  },
}));

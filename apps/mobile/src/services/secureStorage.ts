/**
 * SecureStore service for NOX Guard.
 * Stores sensitive data (recipient email, verification tokens, encryption keys)
 * in the device's encrypted keystore via expo-secure-store.
 */

import * as SecureStore from "expo-secure-store";

const KEYS = {
  recipientEmail: "nox:recipient_email",
  emailVerified: "nox:email_verified",
  verificationToken: "nox:verification_token",
  verificationExpiresAt: "nox:verification_expires_at",
  encryptionKey: "nox:encryption_key",
  deviceId: "nox:device_id",
  fcmToken: "nox:fcm_token",
} as const;

export const SecureStorage = {
  async get<T>(key: string): Promise<T | null> {
    const raw = await SecureStore.getItemAsync(key);
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return raw as unknown as T;
    }
  },

  async set<T>(key: string, value: T): Promise<void> {
    const raw =
      typeof value === "string" ? value : JSON.stringify(value);
    await SecureStore.setItemAsync(key, raw);
  },

  async delete(key: string): Promise<void> {
    await SecureStore.deleteItemAsync(key);
  },

  // Typed helpers
  async getRecipientEmail(): Promise<string | null> {
    return this.get<string>(KEYS.recipientEmail);
  },
  async setRecipientEmail(email: string): Promise<void> {
    await this.set(KEYS.recipientEmail, email);
  },
  async isEmailVerified(): Promise<boolean> {
    const v = await this.get<boolean>(KEYS.emailVerified);
    return v === true;
  },
  async setEmailVerified(verified: boolean): Promise<void> {
    await this.set(KEYS.emailVerified, verified);
  },
  async getVerificationToken(): Promise<string | null> {
    return this.get<string>(KEYS.verificationToken);
  },
  async setVerificationToken(token: string, expiresAt: string): Promise<void> {
    await this.set(KEYS.verificationToken, token);
    await this.set(KEYS.verificationExpiresAt, expiresAt);
  },
  async getVerificationExpiresAt(): Promise<string | null> {
    return this.get<string>(KEYS.verificationExpiresAt);
  },
  async clearVerification(): Promise<void> {
    await this.delete(KEYS.verificationToken);
    await this.delete(KEYS.verificationExpiresAt);
  },
  async getEncryptionKey(): Promise<string | null> {
    return this.get<string>(KEYS.encryptionKey);
  },
  async setEncryptionKey(key: string): Promise<void> {
    await this.set(KEYS.encryptionKey, key);
  },
  async getDeviceId(): Promise<string | null> {
    return this.get<string>(KEYS.deviceId);
  },
  async setDeviceId(id: string): Promise<void> {
    await this.set(KEYS.deviceId, id);
  },
};

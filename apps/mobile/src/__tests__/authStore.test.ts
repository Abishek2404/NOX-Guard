/**
 * Unit tests: permission state handling (auth store + secure storage).
 * Mocks expo-secure-store so tests run without the native keystore.
 */

jest.mock("expo-secure-store", () => {
  const store: Record<string, string> = {};
  return {
    getItemAsync: jest.fn(async (key: string) => (store[key] ?? null)),
    setItemAsync: jest.fn(async (key: string, value: string) => {
      store[key] = value;
    }),
    deleteItemAsync: jest.fn(async (key: string) => {
      delete store[key];
    }),
  };
});

import { useAuthStore } from "@/stores/authStore";
import * as SecureStore from "expo-secure-store";

const flushPromises = () => new Promise((r) => setImmediate(r));

describe("auth store / secure storage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Reset store to initial
    useAuthStore.setState({
      recipientEmail: null,
      emailVerified: false,
      verificationToken: null,
    });
  });

  it("sets and persists recipient email", async () => {
    const { setRecipientEmail } = useAuthStore.getState();
    await setRecipientEmail("user@example.com");
    await flushPromises();
    expect(useAuthStore.getState().recipientEmail).toBe("user@example.com");
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
      "nox:recipient_email",
      "user@example.com"
    );
  });

  it("sets email verification status", async () => {
    const { setEmailVerified } = useAuthStore.getState();
    await setEmailVerified(true);
    await flushPromises();
    expect(useAuthStore.getState().emailVerified).toBe(true);
  });

  it("clears auth and verification tokens", async () => {
    const { setVerificationToken, clearAuth } = useAuthStore.getState();
    await setVerificationToken("tok-123");
    await flushPromises();
    expect(useAuthStore.getState().verificationToken).toBe("tok-123");

    await clearAuth();
    await flushPromises();
    expect(useAuthStore.getState().recipientEmail).toBeNull();
    expect(useAuthStore.getState().emailVerified).toBe(false);
    expect(useAuthStore.getState().verificationToken).toBeNull();
  });

  it("loads recipient email from secure store", async () => {
    await SecureStore.setItemAsync("nox:recipient_email", "stored@example.com");
    await SecureStore.setItemAsync("nox:email_verified", JSON.stringify(true));
    const { loadFromSecureStore } = useAuthStore.getState();
    await loadFromSecureStore();
    await flushPromises();
    expect(useAuthStore.getState().recipientEmail).toBe("stored@example.com");
    expect(useAuthStore.getState().emailVerified).toBe(true);
  });
});

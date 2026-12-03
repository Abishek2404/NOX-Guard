/**
 * Unit tests: role-based session handling.
 * Mocks expo-secure-store and the auth API so no device/network is required.
 */

jest.mock("expo-secure-store", () => {
  const store: Record<string, string> = {};
  return {
    getItemAsync: jest.fn(async (key: string) => store[key] ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => {
      store[key] = value;
    }),
    deleteItemAsync: jest.fn(async (key: string) => {
      delete store[key];
    }),
    __store: store,
  };
});

jest.mock("@/services/authApi", () => ({
  authApi: {
    login: jest.fn(),
    me: jest.fn(),
    logout: jest.fn(async () => ({ ok: true })),
  },
}));

import * as SecureStore from "expo-secure-store";
import { useSessionStore } from "@/stores/sessionStore";
import { authApi } from "@/services/authApi";
import { ApiError } from "@/services/api";
import { homeRouteForRole } from "@/utils/roleRouting";
import type { SessionUser } from "@/types/auth";

const mockedApi = authApi as jest.Mocked<typeof authApi>;
const store = (SecureStore as unknown as { __store: Record<string, string> }).__store;

const customer: SessionUser = {
  id: "u1",
  email: "customer@example.com",
  name: "Customer",
  role: "CUSTOMER",
  status: "ACTIVE",
};

const salesperson: SessionUser = {
  id: "u2",
  email: "seller@example.com",
  name: "Seller",
  role: "SALESPERSON",
  status: "ACTIVE",
  salespersonId: "SP-ABC123",
};

describe("session store", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    for (const key of Object.keys(store)) delete store[key];
    useSessionStore.setState({
      token: null,
      user: null,
      isLoading: false,
      error: null,
    });
  });

  it("persists the token and profile on login", async () => {
    mockedApi.login.mockResolvedValue({ token: "tok-1", user: customer });

    const user = await useSessionStore.getState().login("customer@example.com", "password123");

    expect(user.role).toBe("CUSTOMER");
    expect(useSessionStore.getState().token).toBe("tok-1");
    expect(useSessionStore.getState().user?.email).toBe("customer@example.com");
    expect(store["nox:session_token"]).toBe("tok-1");
  });

  it("records an error and rethrows when login fails", async () => {
    mockedApi.login.mockRejectedValue(new Error("Invalid credentials"));

    await expect(
      useSessionStore.getState().login("customer@example.com", "wrong")
    ).rejects.toThrow("Invalid credentials");

    const state = useSessionStore.getState();
    expect(state.token).toBeNull();
    expect(state.error).toBe("Invalid credentials");
  });

  it("restores a saved session", async () => {
    store["nox:session_token"] = "tok-2";
    store["nox:session_user"] = JSON.stringify(salesperson);
    mockedApi.me.mockResolvedValue({ user: salesperson });

    await useSessionStore.getState().loadSession();

    const state = useSessionStore.getState();
    expect(state.token).toBe("tok-2");
    expect(state.user?.role).toBe("SALESPERSON");
    expect(state.user?.salespersonId).toBe("SP-ABC123");
    expect(mockedApi.me).toHaveBeenCalledWith("tok-2");
  });

  it("keeps the cached session when the backend is unreachable", async () => {
    store["nox:session_token"] = "tok-offline";
    store["nox:session_user"] = JSON.stringify(customer);
    mockedApi.me.mockRejectedValue(new Error("Network request failed"));

    await useSessionStore.getState().loadSession();

    expect(useSessionStore.getState().token).toBe("tok-offline");
    expect(useSessionStore.getState().user?.role).toBe("CUSTOMER");
  });

  it("clears the session when the backend rejects the token", async () => {
    store["nox:session_token"] = "tok-revoked";
    store["nox:session_user"] = JSON.stringify(customer);
    mockedApi.me.mockRejectedValue(new ApiError("Invalid or expired token", 401));

    await useSessionStore.getState().loadSession();

    expect(useSessionStore.getState().token).toBeNull();
    expect(useSessionStore.getState().user).toBeNull();
    expect(store["nox:session_token"]).toBeUndefined();
  });

  it("clears a corrupt saved profile", async () => {
    store["nox:session_token"] = "tok-3";
    store["nox:session_user"] = "{not-json";

    await useSessionStore.getState().loadSession();

    expect(useSessionStore.getState().token).toBeNull();
    expect(store["nox:session_token"]).toBeUndefined();
  });

  it("clears local state on logout", async () => {
    mockedApi.login.mockResolvedValue({ token: "tok-4", user: customer });
    await useSessionStore.getState().login("customer@example.com", "password123");

    await useSessionStore.getState().logout();

    expect(useSessionStore.getState().token).toBeNull();
    expect(useSessionStore.getState().user).toBeNull();
    expect(store["nox:session_token"]).toBeUndefined();
    expect(mockedApi.logout).toHaveBeenCalledWith("tok-4");
  });
});

describe("role routing", () => {
  it("maps each role to its home route", () => {
    expect(homeRouteForRole("SUPER_ADMIN")).toBe("/admin");
    expect(homeRouteForRole("SALESPERSON")).toBe("/salesperson");
    expect(homeRouteForRole("CUSTOMER")).toBe("/customer");
  });
});

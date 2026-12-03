/**
 * Phase 1 unit tests: password hashing, JWT tokens, authentication middleware,
 * role guards, and HTTP-level role enforcement on auth/admin endpoints.
 *
 * No database is required: the user repository and audit service are mocked.
 */

jest.mock("@/repositories/user", () => ({
  findUserByIdentifier: jest.fn(),
  getPublicUserById: jest.fn(),
  createUser: jest.fn(),
  emailExists: jest.fn(),
  salespersonIdExists: jest.fn(),
  listUsers: jest.fn(),
  updateUserStatus: jest.fn(),
  recordLoginSuccess: jest.fn(),
  recordLoginFailure: jest.fn(),
}));

jest.mock("@/services/audit", () => ({
  recordAudit: jest.fn(async () => undefined),
}));

import { buildApp } from "@/index";
import * as userRepo from "@/repositories/user";
import { hashPassword, verifyPassword } from "@/auth/password";
import {
  signDeviceToken,
  signUserToken,
  verifyToken,
} from "@/auth/tokens";
import { authenticate } from "@/middleware/auth";
import { requireRoles } from "@/auth/rbac";

const mocked = userRepo as jest.Mocked<typeof userRepo>;

function makeReply() {
  const reply: any = { statusCode: 200, body: undefined };
  reply.status = (code: number) => {
    reply.statusCode = code;
    return reply;
  };
  reply.send = (body: unknown) => {
    reply.body = body;
    return reply;
  };
  return reply;
}

describe("password hashing", () => {
  it("hashes a password and verifies it", async () => {
    const hash = await hashPassword("correct-horse-battery");
    expect(hash).toMatch(/^scrypt\$[0-9a-f]+\$[0-9a-f]+$/);
    expect(await verifyPassword("correct-horse-battery", hash)).toBe(true);
  });

  it("rejects a wrong password", async () => {
    const hash = await hashPassword("correct-horse-battery");
    expect(await verifyPassword("wrong-password", hash)).toBe(false);
  });

  it("rejects short passwords", async () => {
    await expect(hashPassword("short")).rejects.toThrow();
  });
});

describe("JWT tokens", () => {
  it("round-trips a user token with its role", () => {
    const token = signUserToken({
      sub: "user-1",
      role: "SALESPERSON",
      email: "seller@example.com",
      salespersonId: "SP-ABC123",
    });
    const payload = verifyToken(token);
    expect(payload).toMatchObject({
      sub: "user-1",
      role: "SALESPERSON",
      email: "seller@example.com",
      salespersonId: "SP-ABC123",
      type: "user",
    });
  });

  it("round-trips a device token", () => {
    const token = signDeviceToken("device-1");
    expect(verifyToken(token)).toMatchObject({
      sub: "device-1",
      deviceId: "device-1",
      type: "device",
    });
  });

  it("rejects a malformed token", () => {
    expect(verifyToken("not-a-token")).toBeNull();
  });
});

describe("authenticate middleware", () => {
  it("rejects a missing authorization header", async () => {
    const request: any = { headers: {} };
    const reply = makeReply();
    await authenticate(request, reply);
    expect(reply.statusCode).toBe(401);
  });

  it("rejects an invalid token", async () => {
    const request: any = { headers: { authorization: "Bearer nope" } };
    const reply = makeReply();
    await authenticate(request, reply);
    expect(reply.statusCode).toBe(401);
  });

  it("attaches a user for a valid user token", async () => {
    const token = signUserToken({
      sub: "user-1",
      role: "CUSTOMER",
      email: "customer@example.com",
    });
    const request: any = { headers: { authorization: `Bearer ${token}` } };
    const reply = makeReply();
    await authenticate(request, reply);
    expect(request.user).toMatchObject({
      sub: "user-1",
      role: "CUSTOMER",
      email: "customer@example.com",
    });
    expect(reply.statusCode).toBe(200);
  });

  it("attaches a device for a valid device token", async () => {
    const token = signDeviceToken("device-9");
    const request: any = { headers: { authorization: `Bearer ${token}` } };
    const reply = makeReply();
    await authenticate(request, reply);
    expect(request.device).toEqual({ sub: "device-9", deviceId: "device-9" });
  });
});

describe("requireRoles guard", () => {
  it("rejects unauthenticated principals", async () => {
    const guard = requireRoles("SUPER_ADMIN");
    const reply = makeReply();
    await guard({} as any, reply);
    expect(reply.statusCode).toBe(401);
  });

  it("rejects the wrong role", async () => {
    const guard = requireRoles("SUPER_ADMIN");
    const request: any = {
      user: { sub: "u", role: "SALESPERSON", email: "s@example.com" },
    };
    const reply = makeReply();
    await guard(request, reply);
    expect(reply.statusCode).toBe(403);
  });

  it("allows an allowed role", async () => {
    const guard = requireRoles("SUPER_ADMIN", "SALESPERSON");
    const request: any = {
      user: { sub: "u", role: "SALESPERSON", email: "s@example.com" },
    };
    const reply = makeReply();
    await guard(request, reply);
    expect(reply.statusCode).toBe(200);
  });
});

describe("HTTP role enforcement", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("rejects /api/auth/me without a token", async () => {
    const res = await app.inject({ method: "GET", url: "/api/auth/me" });
    expect(res.statusCode).toBe(401);
  });

  it("returns the signed-in user's own profile", async () => {
    mocked.getPublicUserById.mockResolvedValue({
      id: "u1",
      email: "a@example.com",
      name: "A",
      role: "CUSTOMER",
      status: "ACTIVE",
      salespersonId: null,
      phone: null,
      shopName: null,
      lastLoginAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as any);

    const token = signUserToken({
      sub: "u1",
      role: "CUSTOMER",
      email: "a@example.com",
    });
    const res = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as any).user.id).toBe("u1");
  });

  it("rejects admin user creation without a token", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/admin/users",
      payload: { email: "new@example.com", password: "password123", role: "CUSTOMER" },
    });
    expect(res.statusCode).toBe(401);
  });

  it("forbids a salesperson from creating accounts", async () => {
    const token = signUserToken({
      sub: "s1",
      role: "SALESPERSON",
      email: "seller@example.com",
      salespersonId: "SP-1",
    });
    const res = await app.inject({
      method: "POST",
      url: "/api/admin/users",
      headers: { authorization: `Bearer ${token}` },
      payload: { email: "new@example.com", password: "password123", role: "CUSTOMER" },
    });
    expect(res.statusCode).toBe(403);
  });

  it("allows a super admin to create a salesperson", async () => {
    mocked.emailExists.mockResolvedValue(false);
    mocked.salespersonIdExists.mockResolvedValue(false);
    mocked.createUser.mockResolvedValue({
      id: "u2",
      email: "new@example.com",
      name: null,
      role: "SALESPERSON",
      status: "ACTIVE",
      salespersonId: "SP-ABC123",
      phone: null,
      shopName: null,
      lastLoginAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as any);

    const token = signUserToken({
      sub: "admin1",
      role: "SUPER_ADMIN",
      email: "admin@example.com",
    });
    const res = await app.inject({
      method: "POST",
      url: "/api/admin/users",
      headers: { authorization: `Bearer ${token}` },
      payload: { email: "new@example.com", password: "password123", role: "SALESPERSON" },
    });
    expect(res.statusCode).toBe(201);
    expect((res.json() as any).user.role).toBe("SALESPERSON");
  });

  it("logs in an active user with a valid password", async () => {
    const passwordHash = await hashPassword("correct-horse-battery");
    mocked.findUserByIdentifier.mockResolvedValue({
      id: "u3",
      email: "customer@example.com",
      passwordHash,
      name: "Customer",
      role: "CUSTOMER",
      status: "ACTIVE",
      salespersonId: null,
      phone: null,
      shopName: null,
      lastLoginAt: null,
      failedLoginAttempts: 0,
      lockedUntil: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as any);
    mocked.getPublicUserById.mockResolvedValue({
      id: "u3",
      email: "customer@example.com",
      role: "CUSTOMER",
      status: "ACTIVE",
      salespersonId: null,
    } as any);

    const res = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { identifier: "customer@example.com", password: "correct-horse-battery" },
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as any).token).toBeDefined();
    expect(mocked.recordLoginSuccess).toHaveBeenCalledWith("u3");
  });

  it("rejects a wrong password and records the failure", async () => {
    const passwordHash = await hashPassword("correct-horse-battery");
    mocked.findUserByIdentifier.mockResolvedValue({
      id: "u4",
      email: "customer@example.com",
      passwordHash,
      role: "CUSTOMER",
      status: "ACTIVE",
      salespersonId: null,
      failedLoginAttempts: 0,
      lockedUntil: null,
    } as any);

    const res = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { identifier: "customer@example.com", password: "wrong-password" },
    });
    expect(res.statusCode).toBe(401);
    expect(mocked.recordLoginFailure).toHaveBeenCalledWith("u4");
  });

  it("forbids a customer from reading the audit trail", async () => {
    const token = signUserToken({
      sub: "c1",
      role: "CUSTOMER",
      email: "customer@example.com",
    });
    const res = await app.inject({
      method: "GET",
      url: "/api/admin/audit-logs",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(403);
  });

  it("rejects an unauthenticated security event listing", async () => {
    const res = await app.inject({ method: "GET", url: "/api/security-events" });
    expect(res.statusCode).toBe(401);
  });

  it("forbids a salesperson from listing security events", async () => {
    const token = signUserToken({
      sub: "s1",
      role: "SALESPERSON",
      email: "seller@example.com",
      salespersonId: "SP-1",
    });
    const res = await app.inject({
      method: "GET",
      url: "/api/security-events",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(403);
  });

  it("rejects an unknown account without revealing it exists", async () => {
    mocked.findUserByIdentifier.mockResolvedValue(null);

    const res = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { identifier: "nobody@example.com", password: "whatever123" },
    });
    expect(res.statusCode).toBe(401);
    expect((res.json() as any).error).toBe("Invalid credentials");
  });

  it("rejects a suspended account", async () => {
    mocked.findUserByIdentifier.mockResolvedValue({
      id: "u5",
      email: "suspended@example.com",
      passwordHash: "scrypt$aa$bb",
      role: "SALESPERSON",
      status: "SUSPENDED",
      salespersonId: "SP-5",
      failedLoginAttempts: 0,
      lockedUntil: null,
    } as any);

    const res = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { identifier: "suspended@example.com", password: "whatever123" },
    });
    expect(res.statusCode).toBe(403);
  });
});

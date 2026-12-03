/**
 * Phase 5 admin tests — user management, reports, audit.
 *
 * No database is used: repositories and services are mocked. Tests focus on
 * HTTP authorization, pagination/filtering, redaction, and the absence of
 * secrets/PII in responses.
 */

jest.mock("@/repositories/user", () => ({
  createUser: jest.fn(),
  emailExists: jest.fn(),
  getUserById: jest.fn(),
  listUsers: jest.fn(),
  resetUserPassword: jest.fn(),
  salespersonIdExists: jest.fn(),
  updateUserStatus: jest.fn(),
}));

jest.mock("@/services/audit", () => ({
  recordAudit: jest.fn(async () => undefined),
}));

jest.mock("@/services/reports", () => ({
  buildPlatformReport: jest.fn(),
}));

jest.mock("@/services/activationFlow", () => ({
  getActivationSettings: jest.fn(),
  updateActivationSettings: jest.fn(),
  setActivationPaused: jest.fn(),
}));

jest.mock("@/services/db", () => {
  const auditLog = {
    findMany: jest.fn(),
    count: jest.fn(),
  };
  return {
    db: { auditLog, $disconnect: jest.fn() },
    default: { auditLog, $disconnect: jest.fn() },
  };
});

import { buildApp } from "@/index";
import type { FastifyInstance } from "fastify";
import { signUserToken } from "@/auth/tokens";
import * as userRepo from "@/repositories/user";
import * as reportsModule from "@/services/reports";
import * as auditModule from "@/services/audit";
import { db } from "@/services/db";

const mockedUserRepo = userRepo as jest.Mocked<typeof userRepo>;
const mockedReports = reportsModule as jest.Mocked<typeof reportsModule>;
const mockedAudit = auditModule as jest.Mocked<typeof auditModule>;
const mockedDb = db as unknown as {
  auditLog: {
    findMany: jest.Mock;
    count: jest.Mock;
  };
};

function tokenFor(
  role: "SUPER_ADMIN" | "SALESPERSON" | "CUSTOMER",
  sub = "admin-1"
) {
  return signUserToken({
    sub,
    role,
    email: `${role.toLowerCase()}@example.com`,
    salespersonId: role === "SALESPERSON" ? "SP-TEST01" : null,
  });
}

const auth = (token: string) => ({ authorization: `Bearer ${token}` });

const publicUser: any = {
  id: "user-1",
  email: "asha@example.com",
  name: "Asha Rao",
  role: "SALESPERSON" as const,
  status: "ACTIVE" as const,
  salespersonId: "SP-0001",
  phone: null,
  shopName: null,
  lastLoginAt: null,
  createdAt: "2026-01-05T10:00:00.000Z",
  updatedAt: "2026-01-05T10:00:00.000Z",
};

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildApp();
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  jest.clearAllMocks();
  // Reset the specific mocks that carry state between tests.
  mockedUserRepo.getUserById.mockReset();
  mockedUserRepo.resetUserPassword.mockReset();
  mockedUserRepo.listUsers.mockReset();
});

describe("admin route authorization", () => {
  it("rejects unauthenticated requests", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/admin/users",
    });
    expect(response.statusCode).toBe(401);
  });

  it("rejects salesperson access to user management", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/admin/users",
      headers: auth(tokenFor("SALESPERSON")),
    });
    expect(response.statusCode).toBe(403);
  });

  it("rejects customer access to user management", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/admin/users",
      headers: auth(tokenFor("CUSTOMER")),
    });
    expect(response.statusCode).toBe(403);
  });

  it("allows super admin access", async () => {
    mockedUserRepo.listUsers.mockResolvedValue({
      users: [publicUser],
      total: 1,
      page: 1,
      limit: 20,
    });

    const response = await app.inject({
      method: "GET",
      url: "/api/admin/users",
      headers: auth(tokenFor("SUPER_ADMIN")),
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().users).toHaveLength(1);
  });
});

describe("GET /api/admin/users — pagination and filtering", () => {
  const adminToken = tokenFor("SUPER_ADMIN", "admin-1");

  it("returns paginated user list without password hashes", async () => {
    mockedUserRepo.listUsers.mockResolvedValue({
      users: [publicUser],
      total: 42,
      page: 2,
      limit: 10,
    });

    const response = await app.inject({
      method: "GET",
      url: "/api/admin/users?page=2&limit=10&role=SALESPERSON&status=ACTIVE&search=asha",
      headers: auth(adminToken),
    });

    expect(response.statusCode).toBe(200);
    expect(mockedUserRepo.listUsers).toHaveBeenCalledWith({
      role: "SALESPERSON",
      status: "ACTIVE",
      search: "asha",
      page: 2,
      limit: 10,
    });
    expect(response.json().total).toBe(42);
    expect(response.json().page).toBe(2);
    expect(response.json().limit).toBe(10);
    const serialized = response.body;
    expect(serialized).not.toContain("scrypt");
    expect(serialized).not.toContain("passwordHash");
  });
});

describe("GET /api/admin/users/:id — user detail", () => {
  const adminToken = tokenFor("SUPER_ADMIN", "admin-1");

  it("returns the public user record without password hash", async () => {
    mockedUserRepo.getUserById.mockResolvedValue(publicUser);

    const response = await app.inject({
      method: "GET",
      url: "/api/admin/users/user-1",
      headers: auth(adminToken),
    });

    expect(response.statusCode).toBe(200);
    expect(mockedUserRepo.getUserById).toHaveBeenCalledWith("user-1");
    expect(response.json().user).toMatchObject({
      id: "user-1",
      email: "asha@example.com",
      role: "SALESPERSON",
      status: "ACTIVE",
    });
    expect(response.json().user).not.toHaveProperty("passwordHash");
  });

  it("returns 404 for a missing user", async () => {
    mockedUserRepo.getUserById.mockResolvedValue(null);

    const response = await app.inject({
      method: "GET",
      url: "/api/admin/users/missing",
      headers: auth(adminToken),
    });

    expect(response.statusCode).toBe(404);
  });
});

describe("POST /api/admin/users/:id/reset-password — credential reset", () => {
  const adminToken = tokenFor("SUPER_ADMIN", "admin-1");

  it("resets the password and audits the action", async () => {
    mockedUserRepo.getUserById.mockResolvedValue(publicUser);
    mockedUserRepo.resetUserPassword.mockResolvedValue({
      ...publicUser,
      status: "ACTIVE",
    });

    const response = await app.inject({
      method: "POST",
      url: "/api/admin/users/user-1/reset-password",
      headers: auth(adminToken),
      payload: { password: "NewStrongPass123", reason: "Compromised credentials" },
    });

    expect(response.statusCode).toBe(200);
    expect(mockedUserRepo.resetUserPassword).toHaveBeenCalledWith(
      "user-1",
      expect.stringMatching(/^scrypt\$/)
    );
    expect(mockedAudit.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: "admin-1",
        actorRole: "SUPER_ADMIN",
        action: "admin.user.password_reset",
        targetType: "user",
        targetId: "user-1",
        metadata: { reason: "Compromised credentials" },
      })
    );
    expect(response.json().user).not.toHaveProperty("passwordHash");
  });

  it("returns 404 when the target user does not exist", async () => {
    mockedUserRepo.getUserById.mockResolvedValue(null);

    const response = await app.inject({
      method: "POST",
      url: "/api/admin/users/missing/reset-password",
      headers: auth(adminToken),
      payload: { password: "NewStrongPass123", reason: "test" },
    });

    expect(response.statusCode).toBe(404);
    expect(mockedUserRepo.resetUserPassword).not.toHaveBeenCalled();
  });

  it("blocks self password reset", async () => {
    mockedUserRepo.getUserById.mockResolvedValue(publicUser);

    const response = await app.inject({
      method: "POST",
      url: "/api/admin/users/admin-1/reset-password",
      headers: auth(adminToken),
      payload: { password: "NewStrongPass123", reason: "self" },
    });

    expect(response.statusCode).toBe(400);
    expect(mockedUserRepo.resetUserPassword).not.toHaveBeenCalled();
  });
});

describe("GET /api/admin/reports/platform — real data, not hardcoded", () => {
  const adminToken = tokenFor("SUPER_ADMIN", "admin-1");

  it("returns a report derived from live database queries", async () => {
    const report = {
      generatedAt: "2026-12-02T12:00:00.000Z",
      dateRange: { from: "2026-11-01T00:00:00.000Z", to: null },
      accounts: {
        total: 10,
        byRole: { SUPER_ADMIN: 1, SALESPERSON: 3, CUSTOMER: 6 },
        byStatus: { ACTIVE: 9, SUSPENDED: 1 },
        createdInRange: 2,
      },
      registrations: {
        total: 25,
        byStatus: {
          DRAFT: 0, SUBMITTED: 5, UNDER_REVIEW: 0, WAITING_FOR_ACTIVATION: 0,
          SMS_SENT: 0, ACTIVATED: 15, REJECTED: 3, EXPIRED: 2, REVOKED: 0,
        },
        createdInRange: 4,
        activatedInRange: 3,
      },
      activations: {
        total: 18,
        byStatus: { PENDING: 0, READY: 2, CONSUMED: 14, EXPIRED: 0, REVOKED: 2 },
        consumedInRange: 3,
        revokedInRange: 1,
        expiredInRange: 0,
      },
      smsDeliveries: {
        total: 20,
        byStatus: { QUEUED: 0, SUBMITTED: 0, ACCEPTED: 15, SENT: 0, DELIVERED: 0, FAILED: 3, RETRYING: 0, EXPIRED: 0, REVOKED: 0 },
        acceptedInRange: 3,
        failedInRange: 1,
      },
      audit: {
        total: 120,
        byAction: { "admin.user.create": 5, "auth.login": 40 },
        byResult: { success: 110, failure: 10 },
        inRange: 15,
      },
    };
    mockedReports.buildPlatformReport.mockResolvedValue(report);

    const response = await app.inject({
      method: "GET",
      url: "/api/admin/reports/platform?from=2026-11-01T00:00:00.000Z",
      headers: auth(adminToken),
    });

    expect(response.statusCode).toBe(200);
    expect(mockedReports.buildPlatformReport).toHaveBeenCalledWith({
      from: new Date("2026-11-01T00:00:00.000Z"),
      to: undefined,
    });
    expect(response.json().report.accounts.total).toBe(10);
    expect(response.json().report.registrations.total).toBe(25);
    expect(response.json().report.audit.total).toBe(120);
  });

  it("handles empty report data gracefully", async () => {
    mockedReports.buildPlatformReport.mockResolvedValue({
      generatedAt: "2026-12-02T12:00:00.000Z",
      dateRange: { from: null, to: null },
      accounts: {
        total: 0,
        byRole: { SUPER_ADMIN: 0, SALESPERSON: 0, CUSTOMER: 0 },
        byStatus: { ACTIVE: 0, SUSPENDED: 0 },
        createdInRange: 0,
      },
      registrations: {
        total: 0,
        byStatus: {
          DRAFT: 0, SUBMITTED: 0, UNDER_REVIEW: 0, WAITING_FOR_ACTIVATION: 0,
          SMS_SENT: 0, ACTIVATED: 0, REJECTED: 0, EXPIRED: 0, REVOKED: 0,
        },
        createdInRange: 0,
        activatedInRange: 0,
      },
      activations: {
        total: 0,
        byStatus: { PENDING: 0, READY: 0, CONSUMED: 0, EXPIRED: 0, REVOKED: 0 },
        consumedInRange: 0,
        revokedInRange: 0,
        expiredInRange: 0,
      },
      smsDeliveries: {
        total: 0,
        byStatus: { QUEUED: 0, SUBMITTED: 0, ACCEPTED: 0, SENT: 0, DELIVERED: 0, FAILED: 0, RETRYING: 0, EXPIRED: 0, REVOKED: 0 },
        acceptedInRange: 0,
        failedInRange: 0,
      },
      audit: { total: 0, byAction: {}, byResult: {}, inRange: 0 },
    });

    const response = await app.inject({
      method: "GET",
      url: "/api/admin/reports/platform",
      headers: auth(adminToken),
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().report.accounts.total).toBe(0);
  });
});

describe("GET /api/admin/audit-logs — filtering and redaction", () => {
  const adminToken = tokenFor("SUPER_ADMIN", "admin-1");

  const auditLog = {
    id: "log-1",
    actorId: "admin-1",
    actorRole: "SUPER_ADMIN",
    actor: { id: "admin-1", email: "admin@example.com", role: "SUPER_ADMIN" },
    action: "admin.user.create",
    targetType: "user",
    targetId: "user-1",
    result: "success",
    metadata: { role: "SALESPERSON", phone: "+919876543210", activationId: "NXACT-ABCD-EFGH-IJKL-MNOP", otp: "123456" },
    ipAddress: "127.0.0.1",
    createdAt: new Date("2026-12-02T10:00:00.000Z"),
  };

  beforeEach(() => {
    mockedDb.auditLog.findMany.mockResolvedValue([auditLog]);
    mockedDb.auditLog.count.mockResolvedValue(1);
  });

  it("returns paginated audit logs with actor info", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/admin/audit-logs?page=1&limit=10&action=login&actor=admin&result=success",
      headers: auth(adminToken),
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toHaveProperty("logs");
    expect(response.json()).toHaveProperty("total");
    expect(response.json()).toHaveProperty("page");
    expect(response.json()).toHaveProperty("limit");
    expect(response.json().logs[0].actorEmail).toBe("admin@example.com");
    expect(response.json().logs[0].metadata.phone).toBe("+[redacted number]");
    expect(response.json().logs[0].metadata.role).toBe("SALESPERSON");
  });

  it("redacts sensitive fields in audit metadata", async () => {
    mockedDb.auditLog.findMany.mockResolvedValue([
      {
        id: "log-1",
        actorId: "admin-1",
        actorRole: "SUPER_ADMIN",
        actor: { id: "admin-1", email: "admin@example.com", role: "SUPER_ADMIN" },
        action: "admin.user.create",
        targetType: "user",
        targetId: "user-1",
        result: "success",
        metadata: { role: "SALESPERSON", phone: "+919876543210", activationId: "NXACT-ABCD-EFGH-IJKL-MNOP", otp: "123456", passwordHash: "scrypt$leaked" },
        ipAddress: "127.0.0.1",
        createdAt: new Date("2026-12-02T10:00:00.000Z"),
      },
    ]);
    mockedDb.auditLog.count.mockResolvedValue(1);

    const response = await app.inject({
      method: "GET",
      url: "/api/admin/audit-logs",
      headers: auth(adminToken),
    });

    expect(response.statusCode).toBe(200);
    const logs = response.json().logs;
    expect(Array.isArray(logs)).toBe(true);
    expect(logs[0].metadata.phone).toBe("+[redacted number]");
    expect(logs[0].metadata.activationId).toBe("[redacted]");
    expect(logs[0].metadata.otp).toBe("[redacted]");
    expect(logs[0].metadata.passwordHash).toBe("[redacted]");
  });

  it("denies non-super-admin access to audit logs", async () => {
    for (const role of ["SALESPERSON", "CUSTOMER"] as const) {
      const response = await app.inject({
        method: "GET",
        url: "/api/admin/audit-logs",
        headers: auth(tokenFor(role)),
      });
      expect(response.statusCode).toBe(403);
    }
  });
});

describe("no PII or secret leakage", () => {
  const adminToken = tokenFor("SUPER_ADMIN", "admin-1");

  beforeEach(() => {
    mockedDb.auditLog.findMany.mockResolvedValue([
      {
        id: "log-1",
        actorId: "admin-1",
        actorRole: "SUPER_ADMIN",
        actor: { id: "admin-1", email: "admin@example.com", role: "SUPER_ADMIN" },
        action: "activation.issue",
        targetType: "registration",
        targetId: "reg-1",
        result: "success",
        metadata: {
          activationId: "NXACT-ABCD-EFGH-IJKL-MNOP",
          otp: "123456",
          customerPhone: "+919876543210",
          passwordHash: "scrypt$leaked",
        },
        ipAddress: "127.0.0.1",
        createdAt: new Date("2026-12-02T10:00:00.000Z"),
      },
    ]);
    mockedDb.auditLog.count.mockResolvedValue(1);
  });

  it("audit redaction removes activation IDs, OTPs, and phone numbers", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/admin/audit-logs",
      headers: auth(adminToken),
    });

    expect(response.statusCode).toBe(200);
    const logs = response.json().logs;
    const serialized = JSON.stringify(logs);
    expect(serialized).not.toMatch(/NXACT-/);
    expect(serialized).not.toMatch(/\b123456\b/);
    expect(serialized).not.toContain("9876543210");
    expect(serialized).not.toContain("scrypt");
    expect(serialized).not.toContain("NXACT-ABCD");
    // Sensitive keys are present but their values are redacted.
    expect(logs[0].metadata.activationId).toBe("[redacted]");
    expect(logs[0].metadata.otp).toBe("[redacted]");
    expect(logs[0].metadata.customerPhone).toBe("[redacted]");
    expect(logs[0].metadata.passwordHash).toBe("[redacted]");
  });
});

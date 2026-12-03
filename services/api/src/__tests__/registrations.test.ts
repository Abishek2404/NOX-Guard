/**
 * Phase 2 tests: salesperson customer/device registration.
 *
 * No database is needed — the registration repository and audit service are
 * mocked. These tests cover authorization, ownership scoping, validation,
 * duplicate handling, and safe identifier handling.
 */

jest.mock("@/repositories/registration", () => ({
  referenceExists: jest.fn(),
  findDuplicateDevice: jest.fn(),
  createRegistration: jest.fn(),
  listRegistrationsForSalesperson: jest.fn(),
  listAllRegistrations: jest.fn(),
  findRegistrationForSalesperson: jest.fn(),
  findRegistrationById: jest.fn(),
  statsForSalesperson: jest.fn(),
}));

jest.mock("@/services/audit", () => ({
  recordAudit: jest.fn(async () => undefined),
}));

import { buildApp } from "@/index";
import { Prisma } from "@prisma/client";
import * as registrationRepo from "@/repositories/registration";
import { signUserToken } from "@/auth/tokens";
import {
  formatMaskedIdentifier,
  hashIdentifier,
  identifierLast4,
  isValidImei,
  isValidSerial,
  normalizeIdentifier,
  toPublicRegistration,
} from "@/services/registration";
import type { CustomerRegistration } from "@nox-guard/shared";

const mocked = registrationRepo as jest.Mocked<typeof registrationRepo>;

const VALID_BODY = {
  customerName: "Asha Rao",
  customerPhone: "+91 98765 43210",
  deviceManufacturer: "Samsung",
  deviceModel: "Galaxy S23",
  imei: "356938035643809",
  consentAccepted: true,
  consentVersion: "2026-12-02",
};

function tokenFor(role: "SUPER_ADMIN" | "SALESPERSON" | "CUSTOMER", sub = "sp-1") {
  return signUserToken({
    sub,
    role,
    email: `${role.toLowerCase()}@example.com`,
    salespersonId: role === "SALESPERSON" ? "SP-TEST01" : null,
  });
}

function sampleRegistration(
  overrides: Partial<CustomerRegistration> = {}
): CustomerRegistration {
  const now = new Date().toISOString();
  return {
    id: "reg-1",
    reference: "NX-ABC123",
    status: "SUBMITTED",
    salespersonId: "sp-1",
    customerName: "Asha Rao",
    customerPhone: "+91 98765 43210",
    customerEmail: null,
    customerAddress: null,
    deviceManufacturer: "Samsung",
    deviceModel: "Galaxy S23",
    deviceOsVersion: null,
    identifierType: "IMEI",
    identifierLast4: "3809",
    consentAccepted: true,
    consentVersion: "2026-12-02",
    consentAcceptedAt: now,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe("registration identifier helpers", () => {
  it("normalizes identifiers", () => {
    expect(normalizeIdentifier(" 356-938 035643809 ")).toBe("356938035643809");
    expect(normalizeIdentifier("ab-cd 12")).toBe("ABCD12");
  });

  it("validates IMEI and serial formats", () => {
    expect(isValidImei("356938035643809")).toBe(true);
    expect(isValidImei("35693803564380")).toBe(false);
    expect(isValidImei("35693803564380A")).toBe(false);
    expect(isValidSerial("SN-123456")).toBe(true); // hyphens are normalized away
    expect(isValidSerial("SN123456")).toBe(true);
    expect(isValidSerial("AB1")).toBe(false);
    expect(isValidSerial("SERIAL!")).toBe(false);
  });

  it("keeps only the last four characters", () => {
    expect(identifierLast4("356938035643809")).toBe("3809");
  });

  it("hashes deterministically and never returns the raw value", () => {
    const a = hashIdentifier("IMEI", "356938035643809");
    const b = hashIdentifier("IMEI", "356-938035643809");
    expect(a).toBe(b);
    expect(a).toHaveLength(64);
    expect(a).not.toContain("356938035643809");
    expect(hashIdentifier("SERIAL", "356938035643809")).not.toBe(a);
  });

  it("formats masked identifiers", () => {
    expect(formatMaskedIdentifier("IMEI", "3809")).toBe("•••• •••• •••• 3809");
    expect(formatMaskedIdentifier("SERIAL", "XY12")).toBe("••••XY12");
  });

  it("maps a database record to a public shape without hashes", () => {
    const publicRecord = toPublicRegistration({
      id: "reg-1",
      reference: "NX-ABC123",
      status: "SUBMITTED",
      salespersonId: "sp-1",
      customerName: "Asha",
      customerPhone: "+911234567890",
      customerEmail: null,
      customerAddress: null,
      deviceManufacturer: "Samsung",
      deviceModel: "S23",
      deviceOsVersion: null,
      identifierType: "IMEI",
      imeiHash: "secret-hash",
      imeiLast4: "3809",
      serialHash: "other-hash",
      serialLast4: null,
      consentAccepted: true,
      consentVersion: "v1",
      consentAcceptedAt: new Date("2026-12-02T00:00:00Z"),
      consentTextSnapshot: "text",
      createdAt: new Date("2026-12-02T00:00:00Z"),
      updatedAt: new Date("2026-12-02T00:00:00Z"),
    });

    expect(publicRecord.identifierLast4).toBe("3809");
    expect(JSON.stringify(publicRecord)).not.toContain("secret-hash");
    expect(JSON.stringify(publicRecord)).not.toContain("other-hash");
  });
});

describe("salesperson registration API", () => {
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

  it("rejects unauthenticated requests", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/salesperson/registrations",
      payload: VALID_BODY,
    });
    expect(res.statusCode).toBe(401);
  });

  it("forbids customers and super admins from creating registrations", async () => {
    for (const role of ["CUSTOMER", "SUPER_ADMIN"] as const) {
      const res = await app.inject({
        method: "POST",
        url: "/api/salesperson/registrations",
        headers: { authorization: `Bearer ${tokenFor(role)}` },
        payload: VALID_BODY,
      });
      expect(res.statusCode).toBe(403);
    }
  });

  it("creates a registration attributed to the token's salesperson", async () => {
    mocked.findDuplicateDevice.mockResolvedValue(null);
    mocked.referenceExists.mockResolvedValue(false);
    mocked.createRegistration.mockResolvedValue(sampleRegistration());

    const res = await app.inject({
      method: "POST",
      url: "/api/salesperson/registrations",
      headers: { authorization: `Bearer ${tokenFor("SALESPERSON", "sp-1")}` },
      payload: VALID_BODY,
    });

    expect(res.statusCode).toBe(201);
    expect(mocked.createRegistration).toHaveBeenCalledWith(
      expect.objectContaining({
        salespersonId: "sp-1",
        imeiHash: hashIdentifier("IMEI", VALID_BODY.imei),
        imeiLast4: "3809",
        identifierType: "IMEI",
        consentAcceptedAt: expect.any(Date),
      })
    );

    const body = res.json() as { registration: CustomerRegistration };
    expect(body.registration.reference).toBe("NX-ABC123");
    expect(body.registration.identifierLast4).toBe("3809");
    expect(JSON.stringify(body)).not.toContain(VALID_BODY.imei);
    expect(JSON.stringify(body)).not.toContain("imeiHash");
  });

  it("ignores a client-supplied salespersonId", async () => {
    mocked.findDuplicateDevice.mockResolvedValue(null);
    mocked.referenceExists.mockResolvedValue(false);
    mocked.createRegistration.mockResolvedValue(sampleRegistration());

    const res = await app.inject({
      method: "POST",
      url: "/api/salesperson/registrations",
      headers: { authorization: `Bearer ${tokenFor("SALESPERSON", "sp-1")}` },
      payload: { ...VALID_BODY, salespersonId: "sp-other" },
    });

    // Fastify's schema strips unknown properties; attribution always comes from
    // the token, so the client cannot register a record for another salesperson.
    expect(res.statusCode).toBe(201);
    expect(mocked.createRegistration).toHaveBeenCalledWith(
      expect.objectContaining({ salespersonId: "sp-1" })
    );
  });

  it("requires consent", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/salesperson/registrations",
      headers: { authorization: `Bearer ${tokenFor("SALESPERSON")}` },
      payload: { ...VALID_BODY, consentAccepted: false },
    });
    expect(res.statusCode).toBe(400);
    expect(mocked.createRegistration).not.toHaveBeenCalled();
  });

  it("requires an IMEI or serial number", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/salesperson/registrations",
      headers: { authorization: `Bearer ${tokenFor("SALESPERSON")}` },
      payload: { ...VALID_BODY, imei: undefined },
    });
    expect(res.statusCode).toBe(400);
    expect(mocked.createRegistration).not.toHaveBeenCalled();
  });

  it("rejects a malformed IMEI", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/salesperson/registrations",
      headers: { authorization: `Bearer ${tokenFor("SALESPERSON")}` },
      payload: { ...VALID_BODY, imei: "12345" },
    });
    expect(res.statusCode).toBe(400);
  });

  it("returns 409 for a duplicate device", async () => {
    mocked.findDuplicateDevice.mockResolvedValue({
      id: "existing",
      reference: "NX-EXISTS",
      status: "SUBMITTED",
      salespersonId: "sp-2",
      createdAt: new Date(),
    } as any);

    const res = await app.inject({
      method: "POST",
      url: "/api/salesperson/registrations",
      headers: { authorization: `Bearer ${tokenFor("SALESPERSON")}` },
      payload: VALID_BODY,
    });

    expect(res.statusCode).toBe(409);
    expect((res.json() as any).code).toBe("DUPLICATE_DEVICE");
    // Never leak the other salesperson's reference.
    expect(JSON.stringify(res.json())).not.toContain("NX-EXISTS");
    expect(mocked.createRegistration).not.toHaveBeenCalled();
  });

  it("returns 409 when the unique index rejects a concurrent duplicate", async () => {
    mocked.findDuplicateDevice.mockResolvedValue(null);
    mocked.referenceExists.mockResolvedValue(false);
    mocked.createRegistration.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
        code: "P2002",
        clientVersion: "test",
        meta: { target: ["imeiHash"] },
      })
    );

    const res = await app.inject({
      method: "POST",
      url: "/api/salesperson/registrations",
      headers: { authorization: `Bearer ${tokenFor("SALESPERSON")}` },
      payload: VALID_BODY,
    });

    expect(res.statusCode).toBe(409);
    expect((res.json() as any).code).toBe("DUPLICATE_DEVICE");
  });

  it("lists only the caller's registrations", async () => {
    mocked.listRegistrationsForSalesperson.mockResolvedValue({
      items: [sampleRegistration()],
      total: 1,
    });

    const res = await app.inject({
      method: "GET",
      url: "/api/salesperson/registrations?salespersonId=sp-other&search=asha",
      headers: { authorization: `Bearer ${tokenFor("SALESPERSON", "sp-1")}` },
    });

    expect(res.statusCode).toBe(200);
    expect(mocked.listRegistrationsForSalesperson).toHaveBeenCalledWith(
      "sp-1",
      expect.objectContaining({ search: "asha" })
    );
    expect((res.json() as any).total).toBe(1);
  });

  it("hides another salesperson's registration behind 404", async () => {
    mocked.findRegistrationForSalesperson.mockResolvedValue(null);

    const res = await app.inject({
      method: "GET",
      url: "/api/salesperson/registrations/reg-owned-by-someone-else",
      headers: { authorization: `Bearer ${tokenFor("SALESPERSON", "sp-1")}` },
    });

    expect(res.statusCode).toBe(404);
    expect(mocked.findRegistrationForSalesperson).toHaveBeenCalledWith(
      "reg-owned-by-someone-else",
      "sp-1"
    );
  });

  it("returns stats for the caller", async () => {
    mocked.statsForSalesperson.mockResolvedValue({
      total: 4,
      submitted: 2,
      waitingForActivation: 1,
      activated: 1,
      rejected: 0,
    });

    const res = await app.inject({
      method: "GET",
      url: "/api/salesperson/registrations/stats",
      headers: { authorization: `Bearer ${tokenFor("SALESPERSON", "sp-1")}` },
    });

    expect(res.statusCode).toBe(200);
    expect((res.json() as any).stats.total).toBe(4);
  });

  it("allows a super admin to browse all registrations", async () => {
    mocked.listAllRegistrations.mockResolvedValue({
      items: [sampleRegistration({ salespersonId: "sp-9" })],
      total: 1,
    });

    const res = await app.inject({
      method: "GET",
      url: "/api/admin/registrations",
      headers: { authorization: `Bearer ${tokenFor("SUPER_ADMIN", "admin-1")}` },
    });

    expect(res.statusCode).toBe(200);
    expect((res.json() as any).registrations[0].salespersonId).toBe("sp-9");
  });

  it("forbids a salesperson from the admin registration list", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/admin/registrations",
      headers: { authorization: `Bearer ${tokenFor("SALESPERSON")}` },
    });
    expect(res.statusCode).toBe(403);
  });
});

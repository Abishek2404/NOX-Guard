/**
 * Phase 4 customer account/dashboard tests.
 *
 * No database is used: the customer repository is mocked, so these tests focus
 * on HTTP authorization, ownership scoping (the token's user id must reach every
 * repository call), masking, and the absence of secrets in responses.
 */

jest.mock("@/repositories/customer", () => ({
  getCustomerAccount: jest.fn(),
  listCustomerRegistrations: jest.fn(),
  listCustomerDevices: jest.fn(),
  findCustomerRegistration: jest.fn(),
  findCustomerDevice: jest.fn(),
  updateCustomerName: jest.fn(),
  reportCustomerDeviceProtection: jest.fn(),
}));

jest.mock("@/services/audit", () => ({
  recordAudit: jest.fn(async () => undefined),
}));

import { buildApp } from "@/index";
import type { FastifyInstance } from "fastify";
import { signUserToken } from "@/auth/tokens";
import * as repo from "@/repositories/customer";
import * as audit from "@/services/audit";
import type {
  CustomerAccountRow,
  CustomerDeviceRow,
  CustomerRegistrationRow,
} from "@/services/customer";

const mockedRepo = repo as jest.Mocked<typeof repo>;
const mockedAudit = audit as jest.Mocked<typeof audit>;

function tokenFor(
  role: "SUPER_ADMIN" | "SALESPERSON" | "CUSTOMER",
  sub = "cust-1"
) {
  return signUserToken({
    sub,
    role,
    email: `${role.toLowerCase()}@example.com`,
    salespersonId: role === "SALESPERSON" ? "SP-TEST01" : null,
  });
}

const auth = (token: string) => ({ authorization: `Bearer ${token}` });

const account: CustomerAccountRow = {
  id: "cust-1",
  email: "asha@example.com",
  name: "Asha Rao",
  status: "ACTIVE",
  phone: "+919876543210",
  createdAt: new Date("2026-01-05T10:00:00.000Z"),
  lastLoginAt: new Date("2026-12-02T09:30:00.000Z"),
};

const registration: CustomerRegistrationRow = {
  id: "reg-1",
  reference: "NX-ABC123",
  status: "ACTIVATED",
  customerPhone: "+919876543210",
  deviceManufacturer: "Samsung",
  deviceModel: "Galaxy S23",
  deviceOsVersion: "14",
  identifierType: "IMEI",
  imeiLast4: "3809",
  serialLast4: null,
  consentAccepted: true,
  consentVersion: "2026-12-02",
  consentAcceptedAt: new Date("2026-12-01T08:00:00.000Z"),
  activationScheduledAt: new Date("2026-12-01T12:00:00.000Z"),
  activatedAt: new Date("2026-12-02T09:45:00.000Z"),
  createdAt: new Date("2026-12-01T07:00:00.000Z"),
  updatedAt: new Date("2026-12-02T09:45:00.000Z"),
  activation: {
    status: "CONSUMED",
    activationIdLast4: "9Q2M",
    expiresAt: new Date("2026-12-03T12:00:00.000Z"),
    deliveries: [{ status: "ACCEPTED" }],
  },
  deviceRegistration: { deviceId: "nx-nx-abc123" },
};

const device: CustomerDeviceRow = {
  deviceId: "nx-nx-abc123",
  deviceManufacturer: "Samsung",
  deviceModel: "Galaxy S23",
  osVersion: "14",
  protectionEnabled: true,
  updatedAt: new Date("2026-12-02T09:50:00.000Z"),
  customerRegistration: {
    reference: "NX-ABC123",
    activatedAt: new Date("2026-12-02T09:45:00.000Z"),
  },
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
});

describe("customer route authorization", () => {
  it("rejects unauthenticated requests", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/customer/overview",
    });
    expect(response.statusCode).toBe(401);
  });

  it("rejects non-customer roles", async () => {
    for (const role of ["SALESPERSON", "SUPER_ADMIN"] as const) {
      const response = await app.inject({
        method: "GET",
        url: "/api/customer/overview",
        headers: auth(tokenFor(role)),
      });
      expect(response.statusCode).toBe(403);
    }
  });

  it("keeps customer-only data away from other roles and vice versa", async () => {
    mockedRepo.getCustomerAccount.mockResolvedValue(account);
    mockedRepo.listCustomerRegistrations.mockResolvedValue([]);
    mockedRepo.listCustomerDevices.mockResolvedValue([]);

    const customerOnSalespersonRoute = await app.inject({
      method: "GET",
      url: "/api/salesperson/registrations",
      headers: auth(tokenFor("CUSTOMER")),
    });
    expect(customerOnSalespersonRoute.statusCode).toBe(403);
  });
});

describe("GET /api/customer/overview", () => {
  it("returns only the signed-in customer's data with masked fields", async () => {
    mockedRepo.getCustomerAccount.mockResolvedValue(account);
    mockedRepo.listCustomerRegistrations.mockResolvedValue([registration]);
    mockedRepo.listCustomerDevices.mockResolvedValue([device]);

    const response = await app.inject({
      method: "GET",
      url: "/api/customer/overview",
      headers: auth(tokenFor("CUSTOMER", "cust-1")),
    });

    expect(response.statusCode).toBe(200);
    expect(mockedRepo.getCustomerAccount).toHaveBeenCalledWith("cust-1");
    expect(mockedRepo.listCustomerRegistrations).toHaveBeenCalledWith("cust-1");
    expect(mockedRepo.listCustomerDevices).toHaveBeenCalledWith("cust-1");

    const body = response.json();
    expect(body.overview.account).toMatchObject({
      id: "cust-1",
      email: "asha@example.com",
      status: "ACTIVE",
      phoneMasked: "+•••••3210",
    });

    const view = body.overview.registrations[0];
    expect(view.reference).toBe("NX-ABC123");
    expect(view.identifierMasked).toBe("•••• •••• •••• 3809");
    expect(view.customerPhoneMasked).toBe("+•••••3210");
    expect(view.consent).toEqual({
      accepted: true,
      version: "2026-12-02",
      acceptedAt: "2026-12-01T08:00:00.000Z",
    });
    expect(view.nextStep).toMatchObject({
      code: "PROTECTION_READY",
      title: "Device linked",
    });
    expect(body.overview.devices[0]).toMatchObject({
      deviceId: "nx-nx-abc123",
      protectionReportedEnabled: true,
      protectionReportedAt: "2026-12-02T09:50:00.000Z",
    });
  });

  it("never exposes raw identifiers, hashes, activation secrets, or passwords", async () => {
    mockedRepo.getCustomerAccount.mockResolvedValue(account);
    mockedRepo.listCustomerRegistrations.mockResolvedValue([registration]);
    mockedRepo.listCustomerDevices.mockResolvedValue([device]);

    const response = await app.inject({
      method: "GET",
      url: "/api/customer/overview",
      headers: auth(tokenFor("CUSTOMER")),
    });
    const serialized = response.body;

    expect(serialized).not.toContain("9876543210");
    expect(serialized).not.toContain("imeiHash");
    expect(serialized).not.toContain("serialHash");
    expect(serialized).not.toContain("activationIdHash");
    expect(serialized).not.toContain("passwordHash");
    expect(serialized).not.toContain("salespersonId");
    expect(serialized).not.toContain("NXACT-");

    const view = response.json().overview.registrations[0];
    expect(view).not.toHaveProperty("customerPhone");
    expect(view).not.toHaveProperty("imeiHash");
    expect(view).not.toHaveProperty("serialHash");
    expect(view).not.toHaveProperty("activationIdHash");
    expect(view.activation).not.toHaveProperty("activationId");
    expect(view.activation).not.toHaveProperty("otpHash");
  });

  it("returns honest empty state for a customer with no linked device", async () => {
    mockedRepo.getCustomerAccount.mockResolvedValue({
      ...account,
      name: null,
      phone: null,
    });
    mockedRepo.listCustomerRegistrations.mockResolvedValue([]);
    mockedRepo.listCustomerDevices.mockResolvedValue([]);

    const response = await app.inject({
      method: "GET",
      url: "/api/customer/overview",
      headers: auth(tokenFor("CUSTOMER")),
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.overview.registrations).toEqual([]);
    expect(body.overview.devices).toEqual([]);
    expect(body.overview.account.phoneMasked).toBeNull();
  });

  it("reports a suspended account without pretending it is protected", async () => {
    mockedRepo.getCustomerAccount.mockResolvedValue({
      ...account,
      status: "SUSPENDED",
    });
    mockedRepo.listCustomerRegistrations.mockResolvedValue([registration]);
    mockedRepo.listCustomerDevices.mockResolvedValue([
      { ...device, protectionEnabled: false },
    ]);

    const response = await app.inject({
      method: "GET",
      url: "/api/customer/overview",
      headers: auth(tokenFor("CUSTOMER")),
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.overview.account.status).toBe("SUSPENDED");
    expect(body.overview.devices[0].protectionReportedEnabled).toBe(false);
    expect(body.overview.devices[0].protectionReportedAt).toBeNull();
  });
});

describe("customer record ownership", () => {
  it("reads a registration using the token's customer id", async () => {
    mockedRepo.findCustomerRegistration.mockResolvedValue(registration);

    const response = await app.inject({
      method: "GET",
      url: "/api/customer/registrations/reg-1",
      headers: auth(tokenFor("CUSTOMER", "cust-1")),
    });

    expect(response.statusCode).toBe(200);
    expect(mockedRepo.findCustomerRegistration).toHaveBeenCalledWith(
      "cust-1",
      "reg-1"
    );
    expect(response.json().registration.identifierMasked).toBe(
      "•••• •••• •••• 3809"
    );
  });

  it("returns 404 for a registration owned by somebody else", async () => {
    mockedRepo.findCustomerRegistration.mockResolvedValue(null);

    const response = await app.inject({
      method: "GET",
      url: "/api/customer/registrations/reg-other",
      headers: auth(tokenFor("CUSTOMER", "cust-1")),
    });

    expect(response.statusCode).toBe(404);
    expect(response.body).not.toContain("reg-other");
    expect(mockedRepo.findCustomerRegistration).toHaveBeenCalledWith(
      "cust-1",
      "reg-other"
    );
  });

  it("reads a device using the token's customer id", async () => {
    mockedRepo.findCustomerDevice.mockResolvedValue(device);

    const response = await app.inject({
      method: "GET",
      url: "/api/customer/devices/nx-nx-abc123",
      headers: auth(tokenFor("CUSTOMER", "cust-1")),
    });

    expect(response.statusCode).toBe(200);
    expect(mockedRepo.findCustomerDevice).toHaveBeenCalledWith(
      "cust-1",
      "nx-nx-abc123"
    );
  });

  it("returns 404 for a device owned by somebody else", async () => {
    mockedRepo.findCustomerDevice.mockResolvedValue(null);

    const response = await app.inject({
      method: "GET",
      url: "/api/customer/devices/nx-other",
      headers: auth(tokenFor("CUSTOMER", "cust-1")),
    });

    expect(response.statusCode).toBe(404);
    expect(mockedRepo.findCustomerDevice).toHaveBeenCalledWith(
      "cust-1",
      "nx-other"
    );
  });
});

describe("customer profile", () => {
  it("updates only the signed-in customer's display name", async () => {
    mockedRepo.getCustomerAccount.mockResolvedValue(account);
    mockedRepo.updateCustomerName.mockResolvedValue({
      ...account,
      name: "Asha R.",
    });

    const response = await app.inject({
      method: "PATCH",
      url: "/api/customer/profile",
      headers: auth(tokenFor("CUSTOMER", "cust-1")),
      payload: { name: "Asha R." },
    });

    expect(response.statusCode).toBe(200);
    expect(mockedRepo.updateCustomerName).toHaveBeenCalledWith(
      "cust-1",
      "Asha R."
    );
    expect(mockedAudit.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: "cust-1",
        action: "customer.profile.update",
      })
    );
    expect(response.json().account.name).toBe("Asha R.");
  });

  it("rejects invalid display names", async () => {
    const response = await app.inject({
      method: "PATCH",
      url: "/api/customer/profile",
      headers: auth(tokenFor("CUSTOMER")),
      payload: { name: "x" },
    });

    expect(response.statusCode).toBe(400);
    expect(mockedRepo.updateCustomerName).not.toHaveBeenCalled();
  });

  it("blocks profile changes for a suspended account", async () => {
    mockedRepo.getCustomerAccount.mockResolvedValue({
      ...account,
      status: "SUSPENDED",
    });

    const response = await app.inject({
      method: "PATCH",
      url: "/api/customer/profile",
      headers: auth(tokenFor("CUSTOMER")),
      payload: { name: "Asha R." },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().code).toBe("ACCOUNT_SUSPENDED");
    expect(mockedRepo.updateCustomerName).not.toHaveBeenCalled();
  });
});

describe("customer support requests", () => {
  it("logs a request and redacts activation IDs, codes, and long numbers", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/customer/support-requests",
      headers: auth(tokenFor("CUSTOMER", "cust-1")),
      payload: {
        category: "activation_help",
        message:
          "My ID NXACT-ABCD-EFGH-JKMN-PQRS says code 123456 and IMEI 123456789012345 is rejected.",
      },
    });

    expect(response.statusCode).toBe(201);
    expect(response.json().ok).toBe(true);
    expect(response.json().reference).toMatch(/^SUP-[0-9A-F]{6}$/);

    const auditCall = mockedAudit.recordAudit.mock.calls[0][0];
    expect(auditCall).toMatchObject({
      actorId: "cust-1",
      actorRole: "CUSTOMER",
      action: "customer.support.request",
      metadata: { category: "activation_help" },
    });
    const logged = String((auditCall.metadata as { message: string }).message);
    expect(logged).not.toContain("NXACT-");
    expect(logged).not.toContain("123456");
    expect(logged).not.toContain("123456789012345");
    expect(logged).toContain("[redacted activation id]");
  });

  it("rejects unsupported categories and short messages", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/customer/support-requests",
      headers: auth(tokenFor("CUSTOMER")),
      payload: { category: "not_a_category", message: "short" },
    });

    expect(response.statusCode).toBe(400);
    expect(mockedAudit.recordAudit).not.toHaveBeenCalled();
  });
});

describe("device protection reports", () => {
  it("stores the report only for the customer's own device", async () => {
    mockedRepo.getCustomerAccount.mockResolvedValue(account);
    mockedRepo.reportCustomerDeviceProtection.mockResolvedValue(device);

    const response = await app.inject({
      method: "POST",
      url: "/api/customer/devices/nx-nx-abc123/protection-report",
      headers: auth(tokenFor("CUSTOMER", "cust-1")),
      payload: { active: true },
    });

    expect(response.statusCode).toBe(200);
    expect(mockedRepo.reportCustomerDeviceProtection).toHaveBeenCalledWith({
      userId: "cust-1",
      deviceId: "nx-nx-abc123",
      active: true,
    });
    expect(mockedAudit.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: "cust-1",
        action: "customer.device.protection_report",
        metadata: { active: true },
      })
    );
  });

  it("returns 404 when the device is not owned by the caller", async () => {
    mockedRepo.getCustomerAccount.mockResolvedValue(account);
    mockedRepo.reportCustomerDeviceProtection.mockResolvedValue(null);

    const response = await app.inject({
      method: "POST",
      url: "/api/customer/devices/nx-other/protection-report",
      headers: auth(tokenFor("CUSTOMER", "cust-1")),
      payload: { active: true },
    });

    expect(response.statusCode).toBe(404);
  });

  it("blocks protection reports for suspended accounts", async () => {
    mockedRepo.getCustomerAccount.mockResolvedValue({
      ...account,
      status: "SUSPENDED",
    });

    const response = await app.inject({
      method: "POST",
      url: "/api/customer/devices/nx-nx-abc123/protection-report",
      headers: auth(tokenFor("CUSTOMER")),
      payload: { active: true },
    });

    expect(response.statusCode).toBe(403);
    expect(mockedRepo.reportCustomerDeviceProtection).not.toHaveBeenCalled();
  });
});

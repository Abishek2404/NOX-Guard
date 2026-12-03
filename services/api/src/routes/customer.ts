/**
 * Customer account and dashboard routes (Phase 4).
 *
 * Access rules:
 *   - every route requires a user token with the CUSTOMER role;
 *   - reads and writes are scoped by `request.user.sub` in the repository, so a
 *     customer can never read or modify another customer's registration,
 *     device, or protection state;
 *   - responses never contain raw IMEI/serial numbers, identifier hashes,
 *     activation secrets, OTPs, or another customer's data.
 */

import { FastifyInstance } from "fastify";
import { randomBytes } from "crypto";
import { z } from "zod";
import { CUSTOMER_SUPPORT_CATEGORY_LABELS } from "@nox-guard/shared";
import type {
  CustomerOverview,
  CustomerSupportCategory,
} from "@nox-guard/shared";
import { authenticate } from "@/middleware/auth";
import { requireRoles } from "@/auth/rbac";
import { recordAudit } from "@/services/audit";
import {
  findCustomerDevice,
  findCustomerRegistration,
  getCustomerAccount,
  listCustomerDevices,
  listCustomerRegistrations,
  reportCustomerDeviceProtection,
  updateCustomerName,
} from "@/repositories/customer";
import {
  redactSensitiveText,
  toCustomerAccountView,
  toCustomerDeviceView,
  toCustomerRegistrationView,
} from "@/services/customer";

const SUPPORT_CATEGORIES = Object.keys(
  CUSTOMER_SUPPORT_CATEGORY_LABELS
) as [CustomerSupportCategory, ...CustomerSupportCategory[]];

const profileSchema = z.object({
  name: z.string().trim().min(2).max(80),
});

const profileJsonSchema = {
  type: "object",
  required: ["name"],
  properties: {
    name: { type: "string", minLength: 2, maxLength: 80 },
  },
  additionalProperties: false,
} as const;

const supportSchema = z.object({
  category: z.enum(SUPPORT_CATEGORIES),
  message: z.string().trim().min(10).max(2000),
});

const supportJsonSchema = {
  type: "object",
  required: ["category", "message"],
  properties: {
    category: { type: "string", enum: SUPPORT_CATEGORIES },
    message: { type: "string", minLength: 10, maxLength: 2000 },
  },
  additionalProperties: false,
} as const;

const protectionSchema = z.object({
  active: z.boolean(),
});

const protectionJsonSchema = {
  type: "object",
  required: ["active"],
  properties: {
    active: { type: "boolean" },
  },
  additionalProperties: false,
} as const;

function supportReference(): string {
  return `SUP-${randomBytes(3).toString("hex").toUpperCase()}`;
}

export default async function customerRoutes(app: FastifyInstance) {
  const customerOnly = {
    preHandler: [authenticate, requireRoles("CUSTOMER")],
  };

  /** The signed-in customer's own dashboard data. */
  app.get("/overview", { ...customerOnly }, async (request, reply) => {
    const userId = request.user!.sub;
    const account = await getCustomerAccount(userId);
    if (!account) {
      return reply.status(401).send({ error: "Account is not active" });
    }

    const [registrations, devices] = await Promise.all([
      listCustomerRegistrations(userId),
      listCustomerDevices(userId),
    ]);

    const fallbackPhone = registrations[0]?.customerPhone ?? null;
    const overview: CustomerOverview = {
      account: toCustomerAccountView(account, fallbackPhone),
      registrations: registrations.map(toCustomerRegistrationView),
      devices: devices.map(toCustomerDeviceView),
      serverTime: new Date().toISOString(),
    };

    reply.header("Cache-Control", "no-store");
    return reply.send({ overview });
  });

  /** One registration owned by the signed-in customer. */
  app.get(
    "/registrations/:id",
    { ...customerOnly },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const registration = await findCustomerRegistration(
        request.user!.sub,
        id
      );
      if (!registration) {
        // Also covers another customer's registration: no existence leak.
        return reply.status(404).send({ error: "Registration not found" });
      }
      reply.header("Cache-Control", "no-store");
      return reply.send({
        registration: toCustomerRegistrationView(registration),
      });
    }
  );

  /** One linked device owned by the signed-in customer. */
  app.get(
    "/devices/:deviceId",
    { ...customerOnly },
    async (request, reply) => {
      const { deviceId } = request.params as { deviceId: string };
      const device = await findCustomerDevice(request.user!.sub, deviceId);
      if (!device) {
        return reply.status(404).send({ error: "Device not found" });
      }
      reply.header("Cache-Control", "no-store");
      return reply.send({ device: toCustomerDeviceView(device) });
    }
  );

  /** Update the customer's own display name. Role, email, and phone are fixed. */
  app.patch(
    "/profile",
    { ...customerOnly, schema: { body: profileJsonSchema } },
    async (request, reply) => {
      const parsed = profileSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: "Enter a valid display name." });
      }

      const account = await getCustomerAccount(request.user!.sub);
      if (!account) {
        return reply.status(401).send({ error: "Account is not active" });
      }
      if (account.status !== "ACTIVE") {
        return reply
          .status(403)
          .send({ error: "Account is suspended", code: "ACCOUNT_SUSPENDED" });
      }

      const updated = await updateCustomerName(
        request.user!.sub,
        parsed.data.name
      );
      if (!updated) {
        return reply.status(404).send({ error: "Account not found" });
      }

      await recordAudit({
        actorId: request.user!.sub,
        actorRole: request.user!.role,
        action: "customer.profile.update",
        targetType: "user",
        targetId: request.user!.sub,
        result: "success",
        ipAddress: request.ip,
      });

      return reply.send({ account: toCustomerAccountView(updated) });
    }
  );

  /**
   * Log a support request. This records the request for review; it does not
   * delete an account, change a phone number, or promise an immediate reply.
   */
  app.post(
    "/support-requests",
    {
      ...customerOnly,
      schema: { body: supportJsonSchema },
      config: { rateLimit: { max: 5, timeWindow: 60_000 } },
    },
    async (request, reply) => {
      const parsed = supportSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .status(400)
          .send({ error: "Choose a category and describe the issue." });
      }

      const reference = supportReference();
      await recordAudit({
        actorId: request.user!.sub,
        actorRole: request.user!.role,
        action: "customer.support.request",
        targetType: "support_request",
        targetId: reference,
        result: "success",
        metadata: {
          category: parsed.data.category,
          message: redactSensitiveText(parsed.data.message),
        },
        ipAddress: request.ip,
      });

      return reply.status(201).send({
        ok: true,
        reference,
        message:
          "Your request was logged for NOX Guard support review. Keep the reference for follow-up.",
      });
    }
  );

  /**
   * Record the protection state reported by this linked device. The app calls
   * this only after the native module confirms monitoring is active; the
   * backend stores the report and never claims more than that.
   */
  app.post(
    "/devices/:deviceId/protection-report",
    {
      ...customerOnly,
      schema: { body: protectionJsonSchema },
      config: { rateLimit: { max: 20, timeWindow: 60_000 } },
    },
    async (request, reply) => {
      const { deviceId } = request.params as { deviceId: string };
      const parsed = protectionSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: "Invalid protection report" });
      }

      const account = await getCustomerAccount(request.user!.sub);
      if (!account) {
        return reply.status(401).send({ error: "Account is not active" });
      }
      if (account.status !== "ACTIVE") {
        return reply
          .status(403)
          .send({ error: "Account is suspended", code: "ACCOUNT_SUSPENDED" });
      }

      const device = await reportCustomerDeviceProtection({
        userId: request.user!.sub,
        deviceId,
        active: parsed.data.active,
      });
      if (!device) {
        return reply.status(404).send({ error: "Device not found" });
      }

      await recordAudit({
        actorId: request.user!.sub,
        actorRole: request.user!.role,
        action: "customer.device.protection_report",
        targetType: "device",
        targetId: deviceId,
        result: "success",
        metadata: { active: parsed.data.active },
        ipAddress: request.ip,
      });

      reply.header("Cache-Control", "no-store");
      return reply.send({ device: toCustomerDeviceView(device) });
    }
  );
}

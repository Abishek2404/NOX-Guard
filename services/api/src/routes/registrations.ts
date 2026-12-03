/**
 * Salesperson route — customer + device registration (Phase 2).
 *
 * Authorization:
 *   - every route requires a user token with the SALESPERSON role
 *   - ownership is always taken from the token (`request.user.sub`); any
 *     `salespersonId` supplied by the client is ignored
 *   - reads are scoped by `salespersonId` in the repository query, so one
 *     salesperson can never see another's records
 *
 * The raw IMEI/serial number is hashed before it reaches the database and is
 * never returned to the client (only the last four digits).
 */

import { FastifyInstance } from "fastify";
import { z } from "zod";
import { Prisma, RegistrationStatus } from "@prisma/client";
import { REGISTRATION_CONSENT_TEXT } from "@nox-guard/shared";
import { authenticate } from "@/middleware/auth";
import { requireRoles } from "@/auth/rbac";
import { recordAudit } from "@/services/audit";
import {
  generateReference,
  hashIdentifier,
  identifierLast4,
  isValidImei,
  isValidSerial,
} from "@/services/registration";
import {
  createRegistration,
  findDuplicateDevice,
  findRegistrationForSalesperson,
  listRegistrationsForSalesperson,
  referenceExists,
  statsForSalesperson,
} from "@/repositories/registration";

const statusSchema = z.enum([
  "DRAFT",
  "SUBMITTED",
  "UNDER_REVIEW",
  "WAITING_FOR_ACTIVATION",
  "SMS_SENT",
  "ACTIVATED",
  "REJECTED",
  "EXPIRED",
  "REVOKED",
]);

const createRegistrationSchema = z
  .object({
    customerName: z.string().trim().min(2).max(120),
    customerPhone: z
      .string()
      .trim()
      .regex(/^\+?[0-9][0-9 ()-]{6,19}$/, "Enter a valid phone number"),
    customerEmail: z.string().trim().email().max(160).optional(),
    customerAddress: z.string().trim().max(300).optional(),
    deviceManufacturer: z.string().trim().min(2).max(80),
    deviceModel: z.string().trim().min(1).max(120),
    deviceOsVersion: z.string().trim().max(40).optional(),
    imei: z.string().trim().optional(),
    serialNumber: z.string().trim().optional(),
    consentAccepted: z.literal(true),
    consentVersion: z.string().trim().min(1).max(40),
  })
  .superRefine((value, ctx) => {
    if (!value.imei && !value.serialNumber) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["imei"],
        message: "Provide an IMEI or a serial number",
      });
    }
    if (value.imei && !isValidImei(value.imei)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["imei"],
        message: "IMEI must be exactly 15 digits",
      });
    }
    if (value.serialNumber && !isValidSerial(value.serialNumber)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["serialNumber"],
        message: "Serial number must be 6–32 letters or digits",
      });
    }
  });

const createRegistrationJsonSchema = {
  type: "object",
  required: [
    "customerName",
    "customerPhone",
    "deviceManufacturer",
    "deviceModel",
    "consentAccepted",
    "consentVersion",
  ],
  properties: {
    customerName: { type: "string", minLength: 2, maxLength: 120 },
    customerPhone: { type: "string", minLength: 7, maxLength: 20 },
    customerEmail: { type: "string", maxLength: 160 },
    customerAddress: { type: "string", maxLength: 300 },
    deviceManufacturer: { type: "string", minLength: 2, maxLength: 80 },
    deviceModel: { type: "string", minLength: 1, maxLength: 120 },
    deviceOsVersion: { type: "string", maxLength: 40 },
    imei: { type: "string", maxLength: 40 },
    serialNumber: { type: "string", maxLength: 64 },
    consentAccepted: { type: "boolean" },
    consentVersion: { type: "string", minLength: 1, maxLength: 40 },
  },
  additionalProperties: false,
} as const;

async function issueReference(): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = generateReference();
    if (!(await referenceExists(candidate))) return candidate;
  }
  // Extremely unlikely; widen the reference rather than fail the request.
  return `${generateReference()}${Date.now().toString(36).toUpperCase()}`;
}

export default async function salespersonRoutes(app: FastifyInstance) {
  const salespersonOnly = {
    preHandler: [authenticate, requireRoles("SALESPERSON")],
  };

  /** Create a customer + device registration. */
  app.post(
    "/registrations",
    { ...salespersonOnly, schema: { body: createRegistrationJsonSchema } },
    async (request, reply) => {
      const salespersonId = request.user!.sub;
      const parsed = createRegistrationSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({
          error: "Invalid registration details",
          details: parsed.error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        });
      }
      const input = parsed.data;

      const imeiHash = input.imei
        ? hashIdentifier("IMEI", input.imei)
        : null;
      const serialHash = input.serialNumber
        ? hashIdentifier("SERIAL", input.serialNumber)
        : null;

      const duplicate = await findDuplicateDevice({ imeiHash, serialHash });
      if (duplicate) {
        await recordAudit({
          actorId: salespersonId,
          actorRole: request.user!.role,
          action: "salesperson.registration.create",
          result: "failure",
          metadata: { reason: "duplicate_device" },
          ipAddress: request.ip,
        });
        return reply.status(409).send({
          error:
            "This device is already registered. Contact an administrator if this is unexpected.",
          code: "DUPLICATE_DEVICE",
        });
      }

      const reference = await issueReference();
      const identifierType = input.imei ? "IMEI" : "SERIAL";

      let registration;
      try {
        registration = await createRegistration({
          reference,
          salespersonId,
          customerName: input.customerName,
          customerPhone: input.customerPhone,
          customerEmail: input.customerEmail ?? null,
          customerAddress: input.customerAddress ?? null,
          deviceManufacturer: input.deviceManufacturer,
          deviceModel: input.deviceModel,
          deviceOsVersion: input.deviceOsVersion ?? null,
          identifierType,
          imeiHash,
          imeiLast4: input.imei ? identifierLast4(input.imei) : null,
          serialHash,
          serialLast4: input.serialNumber
            ? identifierLast4(input.serialNumber)
            : null,
          consentVersion: input.consentVersion,
          consentAcceptedAt: new Date(),
          consentTextSnapshot: REGISTRATION_CONSENT_TEXT,
        });
      } catch (error) {
        // The unique index on imeiHash/serialHash closes the race between the
        // duplicate check and the insert. Report it exactly like the pre-check.
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        ) {
          await recordAudit({
            actorId: salespersonId,
            actorRole: request.user!.role,
            action: "salesperson.registration.create",
            result: "failure",
            metadata: { reason: "duplicate_device" },
            ipAddress: request.ip,
          });
          return reply.status(409).send({
            error:
              "This device is already registered. Contact an administrator if this is unexpected.",
            code: "DUPLICATE_DEVICE",
          });
        }
        throw error;
      }

      await recordAudit({
        actorId: salespersonId,
        actorRole: request.user!.role,
        action: "salesperson.registration.create",
        targetType: "registration",
        targetId: registration.id,
        result: "success",
        metadata: {
          reference: registration.reference,
          status: registration.status,
          identifierType: registration.identifierType,
        },
        ipAddress: request.ip,
      });

      return reply.status(201).send({ registration });
    }
  );

  /** List the signed-in salesperson's own registrations. */
  app.get("/registrations", salespersonOnly, async (request, reply) => {
    const query = request.query as {
      page?: string;
      limit?: string;
      search?: string;
      status?: string;
    };

    const status = statusSchema.safeParse(query.status);

    const { items, total } = await listRegistrationsForSalesperson(
      request.user!.sub,
      {
        page: query.page ? Number(query.page) : 1,
        limit: query.limit ? Number(query.limit) : 20,
        search: query.search,
        status: status.success ? (status.data as RegistrationStatus) : undefined,
      }
    );

    return reply.send({
      registrations: items,
      total,
      page: query.page ? Number(query.page) : 1,
      limit: query.limit ? Number(query.limit) : 20,
    });
  });

  /** Counters for the salesperson home screen. */
  app.get("/registrations/stats", salespersonOnly, async (request, reply) => {
    const stats = await statsForSalesperson(request.user!.sub);
    return reply.send({ stats });
  });

  /** Fetch one of the signed-in salesperson's own registrations. */
  app.get("/registrations/:id", salespersonOnly, async (request, reply) => {
    const { id } = request.params as { id: string };
    const registration = await findRegistrationForSalesperson(
      id,
      request.user!.sub
    );

    if (!registration) {
      // Deliberately indistinguishable from "does not exist" so the response
      // cannot be used to probe other salespersons' record IDs.
      return reply.status(404).send({ error: "Registration not found" });
    }

    return reply.send({ registration });
  });
}

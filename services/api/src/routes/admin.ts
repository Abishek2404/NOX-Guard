/**
 * Super-administrator routes — user/salesperson account management and audit
 * log access. Every route is restricted to the SUPER_ADMIN role on the backend.
 */

import { FastifyInstance } from "fastify";
import { randomBytes } from "crypto";
import { z } from "zod";
import { Prisma, AccountStatus, RegistrationStatus, Role } from "@prisma/client";
import { hashPassword } from "@/auth/password";
import { requireRoles } from "@/auth/rbac";
import { authenticate } from "@/middleware/auth";
import { recordAudit } from "@/services/audit";
import { db } from "@/services/db";
import {
  createUser,
  emailExists,
  getUserById,
  listUsers,
  resetUserPassword,
  salespersonIdExists,
  updateUserStatus,
} from "@/repositories/user";
import {
  findRegistrationById,
  listAllRegistrations,
} from "@/repositories/registration";
import {
  approveRegistration,
  expireRegistrationActivation,
  getActivationAdminDetail,
  getActivationSettings,
  issueActivationForRegistration,
  rejectRegistration,
  retrySmsDelivery,
  revokeRegistrationActivation,
  setActivationPaused,
  updateActivationSettings,
} from "@/services/activationFlow";
import { buildPlatformReport } from "@/services/reports";
import { redactSensitiveText } from "@/services/customer";

const roleSchema = z.enum(["SUPER_ADMIN", "SALESPERSON", "CUSTOMER"]);
const statusSchema = z.enum(["ACTIVE", "SUSPENDED"]);
const registrationStatusSchema = z.enum([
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

const createUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, "Password must be at least 8 characters"),
  name: z.string().min(1).max(120).optional(),
  role: roleSchema,
  phone: z.string().min(3).max(32).optional(),
  shopName: z.string().min(1).max(160).optional(),
  salespersonId: z.string().min(3).max(64).optional(),
});

const createUserJsonSchema = {
  type: "object",
  required: ["email", "password", "role"],
  properties: {
    email: { type: "string", format: "email" },
    password: { type: "string", minLength: 8 },
    name: { type: "string" },
    role: { type: "string", enum: ["SUPER_ADMIN", "SALESPERSON", "CUSTOMER"] },
    phone: { type: "string" },
    shopName: { type: "string" },
    salespersonId: { type: "string" },
  },
  additionalProperties: false,
} as const;

const statusJsonSchema = {
  type: "object",
  required: ["status"],
  properties: {
    status: { type: "string", enum: ["ACTIVE", "SUSPENDED"] },
  },
  additionalProperties: false,
} as const;

/** Phase 3 — activation configuration and actions. */
const activationSettingsSchema = z
  .object({
    delayMinutes: z.number().int().min(0).max(10_080).optional(),
    activationTtlMinutes: z.number().int().min(5).max(10_080).optional(),
    otpTtlMinutes: z.number().int().min(2).max(60).optional(),
    maxOtpAttempts: z.number().int().min(1).max(10).optional(),
    maxSmsAttempts: z.number().int().min(1).max(10).optional(),
    paused: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one setting",
  });

const activationSettingsJsonSchema = {
  type: "object",
  properties: {
    delayMinutes: { type: "integer", minimum: 0, maximum: 10080 },
    activationTtlMinutes: { type: "integer", minimum: 5, maximum: 10080 },
    otpTtlMinutes: { type: "integer", minimum: 2, maximum: 60 },
    maxOtpAttempts: { type: "integer", minimum: 1, maximum: 10 },
    maxSmsAttempts: { type: "integer", minimum: 1, maximum: 10 },
    paused: { type: "boolean" },
  },
  additionalProperties: false,
} as const;

const approveSchema = z.object({ immediate: z.boolean().optional() }).strict();
const approveJsonSchema = {
  type: "object",
  properties: { immediate: { type: "boolean" } },
  additionalProperties: false,
} as const;

const rejectSchema = z.object({
  reason: z.string().trim().min(3).max(300),
});
const rejectJsonSchema = {
  type: "object",
  required: ["reason"],
  properties: { reason: { type: "string", minLength: 3, maxLength: 300 } },
  additionalProperties: false,
} as const;

/** Phase 5 — user management, reports, and audit extensions. */

const resetPasswordSchema = z.object({
  password: z.string().min(8, "Password must be at least 8 characters"),
  reason: z.string().trim().min(3).max(300),
});

const resetPasswordJsonSchema = {
  type: "object",
  required: ["password", "reason"],
  properties: {
    password: { type: "string", minLength: 8 },
    reason: { type: "string", minLength: 3, maxLength: 300 },
  },
  additionalProperties: false,
} as const;

const reportRangeSchema = z.object({
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});

const reportRangeJsonSchema = {
  type: "object",
  properties: {
    from: { type: "string", format: "date-time" },
    to: { type: "string", format: "date-time" },
  },
  additionalProperties: false,
} as const;

const auditFilterSchema = z.object({
  page: z.string().optional(),
  limit: z.string().optional(),
  action: z.string().optional(),
  actor: z.string().optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  result: z.string().optional(),
});

const auditFilterJsonSchema = {
  type: "object",
  properties: {
    page: { type: "string" },
    limit: { type: "string" },
    action: { type: "string" },
    actor: { type: "string" },
    from: { type: "string", format: "date-time" },
    to: { type: "string", format: "date-time" },
    result: { type: "string" },
  },
  additionalProperties: false,
} as const;

/** Fields that must never appear in an audit log response. */
const REDACTED_AUDIT_KEYS = [
  "password",
  "passwordhash",
  "activationid",
  "activationidhash",
  "otp",
  "otphash",
  "imeihash",
  "serialhash",
  "customerphone",
  "customeremail",
  "customername",
];

function redactAuditMetadata(metadata: unknown): unknown {
  if (metadata === null || metadata === undefined) return metadata;
  if (typeof metadata !== "object") return metadata;
  const obj = metadata as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    const lower = key.toLowerCase();
    if (REDACTED_AUDIT_KEYS.some((k) => lower === k || lower.includes(k))) {
      result[key] = "[redacted]";
    } else if (typeof value === "string") {
      result[key] = redactSensitiveText(value);
    } else if (typeof value === "object" && value !== null) {
      result[key] = redactAuditMetadata(value);
    } else {
      result[key] = value;
    }
  }
  return result;
}

function buildDateRangeFilter(range: {
  from?: Date | string | null;
  to?: Date | string | null;
}): Prisma.DateTimeFilter | {} {
  const filters: Prisma.DateTimeFilter = {};
  if (range.from) filters.gte = new Date(range.from);
  if (range.to) filters.lt = new Date(range.to);
  return Object.keys(filters).length > 0 ? filters : {};
}

const revokeSchema = rejectSchema;
const revokeJsonSchema = rejectJsonSchema;

function generateSalespersonId(): string {
  return `SP-${randomBytes(4).toString("hex").toUpperCase()}`;
}

async function issueUniqueSalespersonId(): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = generateSalespersonId();
    if (!(await salespersonIdExists(candidate))) return candidate;
  }
  // Extremely unlikely; fall back to a longer identifier.
  return `SP-${randomBytes(8).toString("hex").toUpperCase()}`;
}

export default async function adminRoutes(app: FastifyInstance) {
  const superAdminOnly = {
    preHandler: [authenticate, requireRoles("SUPER_ADMIN")],
  };

  /** Create a salesperson, administrator, or (foundation) customer account. */
  app.post(
    "/users",
    { ...superAdminOnly, schema: { body: createUserJsonSchema } },
    async (request, reply) => {
      const input = createUserSchema.parse(request.body);

      if (await emailExists(input.email)) {
        return reply.status(409).send({ error: "Email already registered" });
      }

      let salespersonId: string | null = input.salespersonId ?? null;
      if (input.role === "SALESPERSON" && !salespersonId) {
        salespersonId = await issueUniqueSalespersonId();
      }
      if (salespersonId && (await salespersonIdExists(salespersonId))) {
        return reply.status(409).send({ error: "Salesperson ID already in use" });
      }

      const passwordHash = await hashPassword(input.password);
      const user = await createUser({
        email: input.email,
        passwordHash,
        name: input.name ?? null,
        role: input.role as Role,
        salespersonId,
        phone: input.phone ?? null,
        shopName: input.shopName ?? null,
      });

      await recordAudit({
        actorId: request.user?.sub,
        actorRole: request.user?.role,
        action: "admin.user.create",
        targetType: "user",
        targetId: user.id,
        result: "success",
        metadata: { role: user.role, salespersonId: user.salespersonId },
        ipAddress: request.ip,
      });

      return reply.status(201).send({ user });
    }
  );

  /** List accounts, optionally filtered by role/status/search, with pagination. */
  app.get(
    "/users",
    { ...superAdminOnly },
    async (request, reply) => {
      const query = request.query as {
        role?: string;
        status?: string;
        search?: string;
        page?: string;
        limit?: string;
      };

      const role = roleSchema.safeParse(query.role);
      const status = statusSchema.safeParse(query.status);
      const page = Math.max(1, Number(query.page) || 1);
      const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));

      const { users, total } = await listUsers({
        role: role.success ? (role.data as Role) : undefined,
        status: status.success ? (status.data as AccountStatus) : undefined,
        search: query.search,
        page,
        limit,
      });

      return reply.send({ users, total, page, limit });
    }
  );

  /** Inspect one account (read-only, no password hash). */
  app.get(
    "/users/:id",
    { ...superAdminOnly },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const user = await getUserById(id);
      if (!user) {
        return reply.status(404).send({ error: "User not found" });
      }
      return reply.send({ user });
    }
  );

  /** Admin-initiated password reset. The plaintext password is never logged. */
  app.post(
    "/users/:id/reset-password",
    {
      ...superAdminOnly,
      schema: { body: resetPasswordJsonSchema },
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = resetPasswordSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: "Invalid password reset request" });
      }

      const target = await getUserById(id);
      if (!target) {
        return reply.status(404).send({ error: "User not found" });
      }

      if (id === request.user?.sub) {
        return reply
          .status(400)
          .send({ error: "You cannot reset your own password here" });
      }

      const newPasswordHash = await hashPassword(parsed.data.password);
      const updated = await resetUserPassword(id, newPasswordHash);
      if (!updated) {
        return reply.status(404).send({ error: "User not found" });
      }

      await recordAudit({
        actorId: request.user?.sub,
        actorRole: request.user?.role,
        action: "admin.user.password_reset",
        targetType: "user",
        targetId: id,
        result: "success",
        metadata: { reason: parsed.data.reason },
        ipAddress: request.ip,
      });

      return reply.send({ user: updated });
    }
  );

  /** Suspend or reactivate an account. */
  app.patch(
    "/users/:id/status",
    { ...superAdminOnly, schema: { body: statusJsonSchema } },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const { status } = request.body as { status: "ACTIVE" | "SUSPENDED" };

      if (id === request.user?.sub) {
        return reply
          .status(400)
          .send({ error: "You cannot change your own account status" });
      }

      const user = await updateUserStatus(id, status as AccountStatus);

      await recordAudit({
        actorId: request.user?.sub,
        actorRole: request.user?.role,
        action: "admin.user.status_change",
        targetType: "user",
        targetId: id,
        result: "success",
        metadata: { status },
        ipAddress: request.ip,
      });

      return reply.send({ user });
    }
  );

  /** Read the audit trail with filtering and pagination. Logs are append-only. */
  app.get(
    "/audit-logs",
    { ...superAdminOnly },
    async (request, reply) => {
      const query = auditFilterSchema.safeParse(request.query);
      if (!query.success) {
        return reply.status(400).send({ error: "Invalid audit filter" });
      }

      const page = Math.max(1, Number(query.data.page) || 1);
      const limit = Math.min(100, Math.max(1, Number(query.data.limit) || 50));

      const where: Prisma.AuditLogWhereInput = {};
      if (query.data.action) {
        where.action = { contains: query.data.action, mode: "insensitive" };
      }
      if (query.data.actor) {
        where.OR = [
          { actorRole: { contains: query.data.actor, mode: "insensitive" } },
          { actor: { email: { contains: query.data.actor, mode: "insensitive" } } },
        ];
      }
      if (query.data.result) {
        where.result = query.data.result;
      }
      const dateFilter = buildDateRangeFilter({
        from: query.data.from,
        to: query.data.to,
      });
      if (Object.keys(dateFilter).length > 0) {
        where.createdAt = dateFilter;
      }

      const [logs, total] = await Promise.all([
        db.auditLog.findMany({
          where,
          orderBy: { createdAt: "desc" },
          skip: (page - 1) * limit,
          take: limit,
          include: {
            actor: { select: { id: true, email: true, role: true } },
          },
        }),
        db.auditLog.count({ where }),
      ]);

      return reply.send({
        logs: logs.map((log) => ({
          id: log.id,
          actorId: log.actorId,
          actorRole: log.actorRole,
          actorEmail: log.actor?.email ?? null,
          action: log.action,
          targetType: log.targetType,
          targetId: log.targetId,
          result: log.result,
          metadata: redactAuditMetadata(log.metadata),
          ipAddress: log.ipAddress,
          createdAt: log.createdAt.toISOString(),
        })),
        total,
        page,
        limit,
      });
    }
  );

  /** Browse every salesperson registration (read-only oversight). */
  app.get(
    "/registrations",
    { ...superAdminOnly },
    async (request, reply) => {
      const query = request.query as {
        page?: string;
        limit?: string;
        search?: string;
        status?: string;
      };
      const status = registrationStatusSchema.safeParse(query.status);

      const { items, total } = await listAllRegistrations({
        page: query.page ? Number(query.page) : 1,
        limit: query.limit ? Number(query.limit) : 20,
        search: query.search,
        status: status.success ? (status.data as RegistrationStatus) : undefined,
      });

      return reply.send({
        registrations: items,
        total,
        page: query.page ? Number(query.page) : 1,
        limit: query.limit ? Number(query.limit) : 20,
      });
    }
  );

  /** Inspect one registration (read-only). */
  app.get(
    "/registrations/:id",
    { ...superAdminOnly },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const registration = await findRegistrationById(id);
      if (!registration) {
        return reply.status(404).send({ error: "Registration not found" });
      }
      return reply.send({ registration });
    }
  );

  /* ---------------------------------------------------------------- */
  /* Phase 3 — activation administration                              */
  /* ---------------------------------------------------------------- */

  const actorOf = (request: Parameters<typeof authenticate>[0]) => ({
    id: request.user?.sub ?? null,
    role: request.user?.role ?? null,
    ip: request.ip,
  });

  /** Current activation workflow configuration. */
  app.get(
    "/activation/settings",
    { ...superAdminOnly },
    async (_request, reply) => {
      const settings = await getActivationSettings();
      return reply.send({ settings });
    }
  );

  /** Update the delay, expiry, OTP/SMS limits, or paused state. */
  app.put(
    "/activation/settings",
    { ...superAdminOnly, schema: { body: activationSettingsJsonSchema } },
    async (request, reply) => {
      const parsed = activationSettingsSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({
          error: "Invalid activation settings",
          details: parsed.error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        });
      }
      const settings = await updateActivationSettings({
        patch: parsed.data,
        actor: actorOf(request),
      });
      return reply.send({ settings });
    }
  );

  /** Pause automatic issuance and manual issue/resend actions. */
  app.post(
    "/activation/pause",
    { ...superAdminOnly },
    async (request, reply) => {
      const settings = await setActivationPaused({
        paused: true,
        actor: actorOf(request),
      });
      return reply.send({ settings });
    }
  );

  /** Resume processing. */
  app.post(
    "/activation/resume",
    { ...superAdminOnly },
    async (request, reply) => {
      const settings = await setActivationPaused({
        paused: false,
        actor: actorOf(request),
      });
      return reply.send({ settings });
    }
  );

  /** Approve a registration and schedule activation after the configured delay. */
  app.post(
    "/registrations/:id/approve",
    { ...superAdminOnly, schema: { body: approveJsonSchema } },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = approveSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.status(400).send({ error: "Invalid approval request" });
      }
      const result = await approveRegistration({
        registrationId: id,
        actor: actorOf(request),
        immediate: parsed.data.immediate,
      });
      reply.header("Cache-Control", "no-store");
      return reply.send({ registrationId: id, ...result });
    }
  );

  /** Reject a registration; any live activation is revoked first. */
  app.post(
    "/registrations/:id/reject",
    { ...superAdminOnly, schema: { body: rejectJsonSchema } },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = rejectSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: "A rejection reason is required" });
      }
      await rejectRegistration({
        registrationId: id,
        actor: actorOf(request),
        reason: parsed.data.reason,
      });
      return reply.send({ ok: true, registrationId: id });
    }
  );

  /** Issue an activation ID immediately (bypassing the delay). */
  app.post(
    "/registrations/:id/issue-activation",
    { ...superAdminOnly },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const result = await issueActivationForRegistration({
        registrationId: id,
        actor: actorOf(request),
        reason: "manual_issue",
      });
      // The raw ID is shown once so it can be shared if SMS is unavailable.
      reply.header("Cache-Control", "no-store");
      return reply.send({
        registrationId: id,
        ...result,
        rawActivationIdReturnedOnce: true,
      });
    }
  );

  /** Reissue and resend. The previous activation ID is invalidated. */
  app.post(
    "/registrations/:id/resend-activation",
    { ...superAdminOnly },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const result = await issueActivationForRegistration({
        registrationId: id,
        actor: actorOf(request),
        reason: "admin_resend",
      });
      reply.header("Cache-Control", "no-store");
      return reply.send({
        registrationId: id,
        ...result,
        rawActivationIdReturnedOnce: true,
      });
    }
  );

  /** Revoke a live activation. */
  app.post(
    "/registrations/:id/revoke-activation",
    { ...superAdminOnly, schema: { body: revokeJsonSchema } },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = revokeSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: "A revocation reason is required" });
      }
      await revokeRegistrationActivation({
        registrationId: id,
        actor: actorOf(request),
        reason: parsed.data.reason,
      });
      return reply.send({ ok: true, registrationId: id });
    }
  );

  /** Force-expire a ready activation. */
  app.post(
    "/registrations/:id/expire-activation",
    { ...superAdminOnly },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      await expireRegistrationActivation({
        registrationId: id,
        actor: actorOf(request),
      });
      return reply.send({ ok: true, registrationId: id });
    }
  );

  /** Activation state + SMS delivery history (masked, read-only). */
  app.get(
    "/registrations/:id/activation",
    { ...superAdminOnly },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const detail = await getActivationAdminDetail(id);
      return reply.send({ activation: detail });
    }
  );

  /** Safely retry a failed/queued delivery by issuing a fresh activation ID. */
  app.post(
    "/sms-deliveries/:id/retry",
    { ...superAdminOnly },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const result = await retrySmsDelivery({
        deliveryId: id,
        actor: actorOf(request),
      });
      reply.header("Cache-Control", "no-store");
      return reply.send({ deliveryId: id, ...result });
    }
  );

  /* ---------------------------------------------------------------- */
  /* Phase 5 — reports                                                */
  /* ---------------------------------------------------------------- */

  /** Platform-wide report over an optional date range. */
  app.get(
    "/reports/platform",
    { ...superAdminOnly },
    async (request, reply) => {
      const parsed = reportRangeSchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.status(400).send({ error: "Invalid report date range" });
      }
      const report = await buildPlatformReport({
        from: parsed.data.from ? new Date(parsed.data.from) : undefined,
        to: parsed.data.to ? new Date(parsed.data.to) : undefined,
      });
      reply.header("Cache-Control", "no-store");
      return reply.send({ report });
    }
  );
}

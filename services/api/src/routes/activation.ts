/**
 * Customer activation routes (Phase 3).
 *
 * The customer must be signed in with the CUSTOMER role. Both endpoints are
 * rate-limited in addition to the global limiter. Responses never contain
 * customer details before the OTP is verified — only a masked phone number.
 */

import { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import type { ActivationErrorCode } from "@nox-guard/shared";
import { authenticate } from "@/middleware/auth";
import { requireRoles } from "@/auth/rbac";
import { OTP_LENGTH } from "@nox-guard/shared";
import {
  ActivationFlowError,
  startClaim,
  verifyClaim,
} from "@/services/activationFlow";

const startSchema = z.object({
  activationId: z.string().trim().min(10).max(80),
});

const startJsonSchema = {
  type: "object",
  required: ["activationId"],
  properties: {
    activationId: { type: "string", minLength: 10, maxLength: 80 },
  },
  additionalProperties: false,
} as const;

const verifySchema = z.object({
  challengeId: z.string().uuid(),
  otp: z
    .string()
    .trim()
    .regex(new RegExp(`^\\d{${OTP_LENGTH}}$`), "Enter the 6-digit code"),
  /** Optional password the customer creates during self-activation.
   * Never logged or stored in plaintext. */
  password: z.string().min(8, "Password must be at least 8 characters").optional(),
});

const verifyJsonSchema = {
  type: "object",
  required: ["challengeId", "otp"],
  properties: {
    challengeId: { type: "string", format: "uuid" },
    otp: { type: "string", minLength: OTP_LENGTH, maxLength: OTP_LENGTH },
    password: {
      type: "string",
      minLength: 8,
      description: "Optional password the customer creates during activation",
    },
  },
  additionalProperties: false,
} as const;

/** Convert a known flow error into a safe HTTP response. */
export function sendActivationError(
  reply: FastifyReply,
  error: ActivationFlowError
) {
  return reply.status(error.statusCode).send({
    error: error.message,
    code: error.code as ActivationErrorCode,
    ...(error.meta ? { details: error.meta } : {}),
  });
}

export default async function activationRoutes(app: FastifyInstance) {
  const customerOnly = {
    preHandler: [authenticate, requireRoles("CUSTOMER")],
  };

  /**
   * Validate an activation ID and send an OTP to the registered phone.
   * The response deliberately reveals nothing about the customer.
   */
  app.post(
    "/start",
    {
      ...customerOnly,
      schema: { body: startJsonSchema },
      config: { rateLimit: { max: 6, timeWindow: 60_000 } },
    },
    async (request, reply) => {
      const parsed = startSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({
          error: "Enter a valid activation ID.",
          code: "ACTIVATION_INVALID" as ActivationErrorCode,
        });
      }

      try {
        const result = await startClaim({
          activationId: parsed.data.activationId,
          actor: {
            id: request.user!.sub,
            role: request.user!.role,
            ip: request.ip,
          },
        });
        reply.header("Cache-Control", "no-store");
        return reply.send(result);
      } catch (error) {
        if (error instanceof ActivationFlowError) {
          return sendActivationError(reply, error);
        }
        throw error;
      }
    }
  );

  /**
   * Verify the OTP and atomically consume the activation. A successful response
   * is the first point at which customer/device details are returned.
   */
  app.post(
    "/verify",
    {
      ...customerOnly,
      schema: { body: verifyJsonSchema },
      config: { rateLimit: { max: 10, timeWindow: 60_000 } },
    },
    async (request, reply) => {
      const parsed = verifySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({
          error: "Enter the 6-digit verification code.",
          code: "OTP_INVALID" as ActivationErrorCode,
        });
      }

      try {
        const result = await verifyClaim({
          challengeId: parsed.data.challengeId,
          otp: parsed.data.otp,
          customerId: request.user!.sub,
          password: parsed.data.password ?? undefined,
          actor: {
            id: request.user!.sub,
            role: request.user!.role,
            ip: request.ip,
          },
        });
        reply.header("Cache-Control", "no-store");
        return reply.send(result);
      } catch (error) {
        if (error instanceof ActivationFlowError) {
          return sendActivationError(reply, error);
        }
        throw error;
      }
    }
  );
}

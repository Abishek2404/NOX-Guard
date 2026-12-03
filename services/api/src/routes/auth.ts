/**
 * Auth routes — device registration (legacy), account login, session profile,
 * and logout.
 *
 * The mobile app never decides permissions; roles are embedded in a signed JWT
 * and re-checked by the backend on every protected request.
 */

import { FastifyInstance } from "fastify";
import { z } from "zod";
import { upsertDeviceRegistration } from "@/repositories/securityEvent";
import {
  findUserByIdentifier,
  getPublicUserById,
  recordLoginFailure,
  recordLoginSuccess,
} from "@/repositories/user";
import { verifyPassword, hashPassword } from "@/auth/password";
import { signDeviceToken, signUserToken } from "@/auth/tokens";
import { recordAudit } from "@/services/audit";
import { authenticate } from "@/middleware/auth";

const registerSchema = z.object({
  deviceId: z.string().min(1),
  deviceModel: z.string().min(1),
  deviceManufacturer: z.string().min(1),
  osVersion: z.string().min(1),
  sdkVersion: z.number().int().positive(),
});

const registerJsonSchema = {
  type: "object",
  required: ["deviceId", "deviceModel", "deviceManufacturer", "osVersion", "sdkVersion"],
  properties: {
    deviceId: { type: "string" },
    deviceModel: { type: "string" },
    deviceManufacturer: { type: "string" },
    osVersion: { type: "string" },
    sdkVersion: { type: "number" },
  },
  additionalProperties: false,
} as const;

const loginSchema = z.object({
  identifier: z.string().min(1),
  password: z.string().min(1),
});

const loginJsonSchema = {
  type: "object",
  required: ["identifier", "password"],
  properties: {
    identifier: { type: "string" },
    password: { type: "string" },
  },
  additionalProperties: false,
} as const;

/**
 * A valid scrypt hash of a throwaway value. Used to keep the "unknown account"
 * path as slow as the "wrong password" path, so login timing does not reveal
 * whether an account exists. Never used for authentication.
 */
let dummyHashPromise: Promise<string> | null = null;
function getDummyHash(): Promise<string> {
  if (!dummyHashPromise) {
    dummyHashPromise = hashPassword("timing-equalizer-not-a-real-password");
  }
  return dummyHashPromise;
}

export default async function authRoutes(app: FastifyInstance) {
  /**
   * Legacy device registration. Issues a device-scoped token used by the
   * anti-theft capture flow. Preserved for existing devices.
   */
  app.post(
    "/register",
    { schema: { body: registerJsonSchema } },
    async (request, reply) => {
      const { deviceId, deviceModel, deviceManufacturer, osVersion, sdkVersion } =
        registerSchema.parse(request.body);

      await upsertDeviceRegistration({
        deviceId,
        deviceModel,
        deviceManufacturer,
        osVersion,
        sdkVersion,
      });

      const token = signDeviceToken(deviceId);
      return reply.send({ token, deviceId });
    }
  );

  /**
   * Account login for super administrators, salespersons, and customers.
   * Accepts an email address or a salesperson ID.
   */
  app.post(
    "/login",
    {
      schema: { body: loginJsonSchema },
      config: { rateLimit: { max: 10, timeWindow: 60_000 } },
    },
    async (request, reply) => {
      const { identifier, password } = loginSchema.parse(request.body);
      const user = await findUserByIdentifier(identifier);

      // Use a generic message so the endpoint does not reveal whether an
      // account exists.
      const invalid = () =>
        reply.status(401).send({ error: "Invalid credentials" });

      if (!user) {
        await verifyPassword(password, await getDummyHash());
        await recordAudit({
          action: "auth.login",
          result: "failure",
          metadata: { identifier },
          ipAddress: request.ip,
        });
        return invalid();
      }

      if (user.status !== "ACTIVE") {
        await recordAudit({
          actorId: user.id,
          actorRole: user.role,
          action: "auth.login",
          result: "failure",
          metadata: { reason: "account_not_active" },
          ipAddress: request.ip,
        });
        return reply.status(403).send({ error: "Account is suspended" });
      }

      if (user.lockedUntil && user.lockedUntil > new Date()) {
        await recordAudit({
          actorId: user.id,
          actorRole: user.role,
          action: "auth.login",
          result: "failure",
          metadata: { reason: "account_locked" },
          ipAddress: request.ip,
        });
        return reply.status(423).send({ error: "Account temporarily locked" });
      }

      const valid = await verifyPassword(password, user.passwordHash);
      if (!valid) {
        await recordLoginFailure(user.id);
        await recordAudit({
          actorId: user.id,
          actorRole: user.role,
          action: "auth.login",
          result: "failure",
          metadata: { reason: "invalid_password" },
          ipAddress: request.ip,
        });
        return invalid();
      }

      await recordLoginSuccess(user.id);
      const token = signUserToken({
        sub: user.id,
        role: user.role,
        email: user.email,
        salespersonId: user.salespersonId,
      });

      await recordAudit({
        actorId: user.id,
        actorRole: user.role,
        action: "auth.login",
        result: "success",
        ipAddress: request.ip,
      });

      const publicUser = await getPublicUserById(user.id);
      return reply.send({ token, user: publicUser });
    }
  );

  /** Return the signed-in user's own profile. */
  app.get("/me", { preHandler: authenticate }, async (request, reply) => {
    if (!request.user) {
      return reply
        .status(403)
        .send({ error: "This endpoint requires a user account" });
    }

    const user = await getPublicUserById(request.user.sub);
    if (!user || user.status !== "ACTIVE") {
      return reply.status(401).send({ error: "Account is not active" });
    }

    return reply.send({ user });
  });

  /** Stateless logout: the client discards its token. Audited for accountability. */
  app.post("/logout", { preHandler: authenticate }, async (request, reply) => {
    if (request.user) {
      await recordAudit({
        actorId: request.user.sub,
        actorRole: request.user.role,
        action: "auth.logout",
        result: "success",
        ipAddress: request.ip,
      });
    }
    return reply.send({ ok: true });
  });
}

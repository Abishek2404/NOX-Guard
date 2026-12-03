/**
 * Email routes — verification and test alerts.
 * All sending goes through the backend Resend client; the mobile app never
 * handles the Resend API key.
 */

import { FastifyInstance } from "fastify";
import { z } from "zod";
import { sendEmail, buildSecurityAlertEmail } from "@/services/email";
import { db } from "@/services/db";
import { config } from "@/config/env";
import { authenticate } from "@/middleware/auth";
import { requireRoles } from "@/auth/rbac";

const verifySchema = z.object({
  email: z.string().email(),
});

const verifyJsonSchema = {
  type: "object",
  required: ["email"],
  properties: {
    email: { type: "string", format: "email" },
  },
  additionalProperties: false,
} as const;

const testSchema = z.object({
  email: z.string().email(),
});

const testJsonSchema = {
  type: "object",
  required: ["email"],
  properties: {
    email: { type: "string", format: "email" },
  },
  additionalProperties: false,
} as const;

export default async function emailRoutes(app: FastifyInstance) {
  // Request a verification email for a recipient address.
  app.post(
    "/verify",
    {
      preHandler: [
        authenticate,
        requireRoles("SUPER_ADMIN", "SALESPERSON", "CUSTOMER"),
      ],
      schema: { body: verifyJsonSchema },
    },
    async (request, reply) => {
      const { email } = verifySchema.parse(request.body);

      const token = crypto.randomUUID();
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

      await db.emailRecipient.upsert({
        where: { email },
        update: {
          verificationToken: token,
          verificationExpiresAt: expiresAt,
          updatedAt: new Date(),
        },
        create: {
          email,
          verificationToken: token,
          verificationExpiresAt: expiresAt,
        },
      });

      const verifyUrl = `${config.appBaseUrl}/api/email/confirm?token=${token}&email=${encodeURIComponent(email)}`;

      await sendEmail({
        to: email,
        subject: "Verify your NOX Guard alert email",
        html: `
          <h2>Verify your NOX Guard email</h2>
          <p>Click the button below to verify ${email} as your security alert address.</p>
          <a href="${verifyUrl}" style="background:#a855f7;color:#fff;padding:12px 24px;text-decoration:none;border-radius:8px;">Verify email</a>
          <p>This link expires in 24 hours.</p>
        `,
        text: `Verify your NOX Guard email at ${verifyUrl}. This link expires in 24 hours.`,
      });

      return reply.send({ verified: false, message: "Verification email sent." });
    }
  );

  // Confirm verification (click-through from email).
  app.get(
    "/confirm",
    async (request, reply) => {
      const { token, email } = request.query as { token?: string; email?: string };
      if (!token || !email) {
        return reply.status(400).send({ error: "Missing token or email" });
      }

      const recipient = await db.emailRecipient.findUnique({ where: { email } });
      if (
        !recipient ||
        recipient.verificationToken !== token ||
        (recipient.verificationExpiresAt && recipient.verificationExpiresAt < new Date())
      ) {
        return reply.status(400).send({ error: "Invalid or expired verification token" });
      }

      await db.emailRecipient.update({
        where: { email },
        data: {
          verified: true,
          verificationToken: null,
          verificationExpiresAt: null,
        },
      });

      return reply.send({ verified: true, message: "Email verified." });
    }
  );

  // Send a test security alert to the configured recipient.
  app.post(
    "/test",
    {
      preHandler: [
        authenticate,
        requireRoles("SUPER_ADMIN", "SALESPERSON", "CUSTOMER"),
      ],
      schema: { body: testJsonSchema },
    },
    async (request, reply) => {
      const { email } = testSchema.parse(request.body);

      const recipient = await db.emailRecipient.findUnique({ where: { email } });
      if (!recipient || !recipient.verified) {
        return reply.status(400).send({ error: "Email not verified" });
      }

      const emailContent = buildSecurityAlertEmail({
        to: email,
        eventType: "Test alert",
        eventTime: new Date().toISOString(),
        deviceModel: "NOX Guard test device",
        location: undefined,
        hasPhoto: false,
      });

      await sendEmail(emailContent);

      // Test alerts are not tied to a security event, so no EmailDelivery row
      // is written (its eventId is a required foreign key).
      return reply.send({ sent: true, message: "Test email sent." });
    }
  );
}

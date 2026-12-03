/**
 * Security event routes — create, list, and delete security events.
 */

import { FastifyInstance } from "fastify";
import { z } from "zod";
import type { SecurityEventType } from "@nox-guard/shared";
import {
  createSecurityEvent,
  getSecurityEvents,
  getSecurityEventById,
  updateSecurityEventEmail,
  markSecurityEventBackedUp,
  softDeleteSecurityEvent,
  getDeviceRegistration,
} from "@/repositories/securityEvent";
import { sendEmail, buildSecurityAlertEmail } from "@/services/email";
import { db } from "@/services/db";
import { authenticate } from "@/middleware/auth";

const createEventSchema = z.object({
  type: z.string().min(1),
  deviceId: z.string().min(1),
  photoCaptured: z.boolean().optional(),
  photoPath: z.string().optional(),
  locationCaptured: z.boolean().optional(),
  latitude: z.number().optional().nullable(),
  longitude: z.number().optional().nullable(),
  accuracy: z.number().optional().nullable(),
  locationTimestamp: z.string().optional().nullable(),
});

const createEventJsonSchema = {
  type: "object",
  required: ["type", "deviceId"],
  properties: {
    type: { type: "string" },
    deviceId: { type: "string" },
    photoCaptured: { type: "boolean" },
    photoPath: { type: "string" },
    locationCaptured: { type: "boolean" },
    latitude: { type: "number" },
    longitude: { type: "number" },
    accuracy: { type: "number" },
    locationTimestamp: { type: "string" },
  },
  additionalProperties: false,
} as const;

/**
 * Salespersons do not get device/event access in Phase 1: the salesperson →
 * device ownership model (and the activation flow) is a later phase, so there
 * is no rule yet for which devices they may see. Denying is safer than
 * granting blanket access to every device.
 */
function salespersonDeviceAccessDenied(
  request: Parameters<typeof authenticate>[0]
): boolean {
  return request.user?.role === "SALESPERSON";
}

export default async function securityEventRoutes(app: FastifyInstance) {
  // Create a security event (called by mobile app or background worker).
  app.post(
    "",
    { preHandler: authenticate, schema: { body: createEventJsonSchema } },
    async (request, reply) => {
      const { deviceId, ...eventData } = createEventSchema.parse(request.body);

      // Ensure device registration exists
      const device = await getDeviceRegistration(deviceId);
      if (!device) {
        return reply.status(400).send({ error: "Device not registered" });
      }

      // Authorization: a device token may only report for its own device; a
      // customer may only report for a device linked to their account; a super
      // administrator may report for any registered device.
      if (!request.user && !request.device) {
        return reply.status(401).send({ error: "Authentication required" });
      }
      if (salespersonDeviceAccessDenied(request)) {
        return reply
          .status(403)
          .send({ error: "Salesperson device access is not enabled yet" });
      }
      if (request.device && request.device.deviceId !== deviceId) {
        return reply
          .status(403)
          .send({ error: "Forbidden: device token does not match deviceId" });
      }
      if (
        request.user?.role === "CUSTOMER" &&
        device.customerId !== request.user.sub
      ) {
        return reply
          .status(403)
          .send({ error: "Forbidden: device is not linked to this customer" });
      }

      const event = await createSecurityEvent({
        ...eventData,
        type: eventData.type as SecurityEventType,
        deviceId,
        locationTimestamp: eventData.locationTimestamp
          ? new Date(eventData.locationTimestamp)
          : null,
      });

      // Attempt email delivery if the device recipient is configured
      const recipient = await db.emailRecipient.findFirst({
        where: { verified: true },
      });
      if (recipient) {
        try {
          const emailContent = buildSecurityAlertEmail({
            to: recipient.email,
            eventType: event.type,
            eventTime: event.timestamp.toISOString(),
            deviceModel: device.deviceModel,
            location: event.locationCaptured
              ? `${event.latitude?.toFixed(6)}, ${event.longitude?.toFixed(6)}`
              : undefined,
            hasPhoto: event.photoCaptured,
          });

          const result = await sendEmail(emailContent);

          await updateSecurityEventEmail(event.id, true, result?.id);
          await db.emailDelivery.create({
            data: {
              eventId: event.id,
              recipientEmail: recipient.email,
              status: "sent",
              providerMessageId: result?.id,
              sentAt: new Date(),
            },
          });
        } catch (err) {
          // Log and mark as failed; don't fail the event creation
          app.log.error(err, "Failed to send security alert email");
          await updateSecurityEventEmail(event.id, false);
          await db.emailDelivery.create({
            data: {
              eventId: event.id,
              recipientEmail: recipient.email,
              status: "failed",
              errorMessage: String(err),
            },
          });
        }
      }

      return reply.status(201).send(event);
    }
  );

  // List security events (with optional filters).
  app.get(
    "",
    { preHandler: authenticate },
    async (request, reply) => {
      const { page, limit, type } = request.query as {
        page?: string;
        limit?: string;
        type?: string;
      };

      // Authorization scoping: legacy device tokens see only their device;
      // customers see only devices linked to them; super admins see everything.
      // Salespersons are denied until the ownership model exists.
      if (!request.user && !request.device) {
        return reply.status(401).send({ error: "Authentication required" });
      }
      if (salespersonDeviceAccessDenied(request)) {
        return reply
          .status(403)
          .send({ error: "Salesperson device access is not enabled yet" });
      }
      const scope: { deviceId?: string; customerId?: string } = {};
      if (request.device) {
        scope.deviceId = request.device.deviceId;
      } else if (request.user?.role === "CUSTOMER") {
        scope.customerId = request.user.sub;
      }

      const { events, total } = await getSecurityEvents({
        page: page ? Number(page) : 1,
        limit: limit ? Number(limit) : 20,
        type: (type || undefined) as SecurityEventType | undefined,
        ...scope,
      });
      return reply.send({ events, total, page: page ? Number(page) : 1, limit: limit ? Number(limit) : 20 });
    }
  );

  // Delete a single security event.
  app.delete(
    "/:id",
    { preHandler: authenticate },
    async (request, reply) => {
      const { id } = request.params as { id: string };

      if (!request.user && !request.device) {
        return reply.status(401).send({ error: "Authentication required" });
      }
      if (salespersonDeviceAccessDenied(request)) {
        return reply
          .status(403)
          .send({ error: "Salesperson device access is not enabled yet" });
      }

      const event = await getSecurityEventById(id);
      if (!event) {
        return reply.status(404).send({ error: "Event not found" });
      }
      if (request.device && event.deviceId !== request.device.deviceId) {
        return reply.status(403).send({ error: "Forbidden" });
      }
      if (
        request.user?.role === "CUSTOMER" &&
        event.device?.customerId !== request.user.sub
      ) {
        return reply.status(403).send({ error: "Forbidden" });
      }

      await softDeleteSecurityEvent(id);
      return reply.send({ deleted: true });
    }
  );
}

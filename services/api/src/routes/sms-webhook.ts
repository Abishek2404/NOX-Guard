/**
 * SMS delivery webhook routes (Phase 8).
 *
 * Receives delivery receipts from SMS providers (MSG91, Twilio) and advances
 * delivery state forward only. All webhook requests must be authenticated
 * via provider-specific signature verification. Unauthenticated requests
 * are rejected with 401.
 *
 * State transitions only advance forward:
 *   QUEUED -> SUBMITTED -> SENT -> DELIVERED
 *   or terminal: FAILED, EXPIRED, REVOKED
 *
 * Duplicate and out-of-order webhook events are ignored idempotently.
 */

import { FastifyInstance, FastifyReply } from "fastify";
import { SmsDeliveryStatus } from "@prisma/client";
import { recordAudit } from "@/services/audit";
import {
  findDeliveryByProviderMessageId,
  recordDeliveryEvent,
} from "@/repositories/activation";
import {
  verifyMsg91WebhookSignature,
  verifyTwilioWebhookSignature,
} from "@/services/sms";
import { config } from "@/config/env";

/** MSG91 delivery webhook payload. */
/** MSG91 delivery webhook JSON schema. */
const msg91WebhookJsonSchema = {
  type: "object",
  required: ["messageId", "status"],
  properties: {
    messageId: { type: "string", minLength: 1 },
    status: {
      type: "string",
      enum: [
        "delivered",
        "failed",
        "sent",
        "submitted",
        "accepted",
        "rejected",
        "expired",
      ],
    },
    statusText: { type: "string" },
    errorCode: { type: "string" },
    errorMessage: { type: "string" },
  },
  additionalProperties: false,
} as const;

/** Twilio delivery webhook JSON schema (form-encoded). */
const twilioWebhookJsonSchema = {
  type: "object",
  required: ["MessageSid", "MessageStatus"],
  properties: {
    MessageSid: { type: "string", minLength: 1 },
    MessageStatus: {
      type: "string",
      enum: [
        "accepted",
        "queued",
        "sent",
        "delivered",
        "undelivered",
        "failed",
        "receiving",
        "received",
      ],
    },
    ErrorCode: { type: "string" },
    ErrorMessage: { type: "string" },
  },
  additionalProperties: false,
} as const;

function mapMsg91Status(status: string): SmsDeliveryStatus | null {
  switch (status.toLowerCase()) {
    case "submitted":
    case "accepted":
      return SmsDeliveryStatus.SUBMITTED;
    case "sent":
      return SmsDeliveryStatus.SENT;
    case "delivered":
      return SmsDeliveryStatus.DELIVERED;
    case "failed":
    case "rejected":
      return SmsDeliveryStatus.FAILED;
    case "expired":
      return SmsDeliveryStatus.EXPIRED;
    default:
      return null;
  }
}

function mapTwilioStatus(status: string): SmsDeliveryStatus | null {
  switch (status.toLowerCase()) {
    case "accepted":
    case "queued":
      return SmsDeliveryStatus.SUBMITTED;
    case "sent":
      return SmsDeliveryStatus.SENT;
    case "delivered":
      return SmsDeliveryStatus.DELIVERED;
    case "undelivered":
    case "failed":
      return SmsDeliveryStatus.FAILED;
    default:
      return null;
  }
}

/** Verify an MSG91 webhook signature from the request headers. */
function verifyMsg91Webhook(
  rawBody: Buffer,
  headers: Record<string, string | string[] | undefined>
): boolean {
  const signature = Array.isArray(headers["x-msg91-signature"])
    ? headers["x-msg91-signature"][0]
    : headers["x-msg91-signature"];
  if (!signature) return false;
  return verifyMsg91WebhookSignature(rawBody, signature, config.smsWebhookSecret);
}

/** Verify a Twilio webhook signature from the request headers. */
function verifyTwilioWebhook(
  url: string,
  body: Record<string, string>,
  headers: Record<string, string | string[] | undefined>
): boolean {
  const signature = Array.isArray(headers["x-twilio-signature"])
    ? headers["x-twilio-signature"][0]
    : headers["x-twilio-signature"];
  if (!signature || !config.twilioAuthToken) return false;
  return verifyTwilioWebhookSignature(url, body, signature, config.twilioAuthToken);
}

export default async function smsWebhookRoutes(app: FastifyInstance) {
  /** MSG91 delivery webhook. */
  app.post(
    "/msg91",
    { schema: { body: msg91WebhookJsonSchema } },
    async (request, reply) => {
      // Verify webhook authenticity using the raw request body.
      const rawBody = JSON.stringify(request.body ?? {});
      if (!verifyMsg91WebhookSignature(
        rawBody,
        typeof request.headers["x-msg91-signature"] === "string"
          ? request.headers["x-msg91-signature"]
          : Array.isArray(request.headers["x-msg91-signature"])
            ? request.headers["x-msg91-signature"][0]
            : undefined,
        config.smsWebhookSecret
      )) {
        await recordAudit({
          actorId: null,
          actorRole: null,
          action: "sms.webhook.msg91.unauthenticated",
          targetType: "webhook",
          result: "failure",
          ipAddress: request.ip,
        });
        return reply.status(401).send({ error: "Unauthorized webhook" });
      }

      const body = request.body as { messageId: string; status: string; statusText?: string; errorCode?: string; errorMessage?: string };
      const { messageId, status, errorCode, errorMessage } = body;
      const deliveryStatus = mapMsg91Status(status);
      if (!deliveryStatus) {
        return reply.status(400).send({ error: "Unknown delivery status" });
      }

      // Match the delivery by provider message ID.
      const delivery = await findDeliveryByProviderMessageId(messageId);
      if (!delivery) {
        // Unknown message ID — do not confirm delivery.
        await recordAudit({
          actorId: null,
          actorRole: null,
          action: "sms.webhook.msg91.unknown_message",
          targetType: "sms_delivery",
          targetId: messageId,
          result: "failure",
          metadata: { status },
          ipAddress: request.ip,
        });
        return reply.status(404).send({ error: "Message not found" });
      }

      const now = new Date();
      const advanced = await recordDeliveryEvent({
        deliveryId: delivery.id,
        status: deliveryStatus,
        providerMessageId: messageId,
        now,
      });

      await recordAudit({
        actorId: null,
        actorRole: null,
        action: "sms.webhook.msg91.delivery_event",
        targetType: "sms_delivery",
        targetId: delivery.id,
        result: advanced ? "success" : "success",
        metadata: {
          registrationId: delivery.activation.registrationId,
          previousStatus: delivery.status,
          newStatus: deliveryStatus,
          errorCode,
          errorMessage,
        },
        ipAddress: request.ip,
      });

      return reply.send({
        accepted: true,
        advanced,
        deliveryId: delivery.id,
        status: deliveryStatus,
      });
    }
  );

  /** Twilio delivery webhook (form-encoded). */
  app.post(
    "/twilio",
    { schema: { body: twilioWebhookJsonSchema } },
    async (request, reply) => {
      const body = request.body as Record<string, string>;

      if (!verifyTwilioWebhookSignature(
        request.raw.url ?? "",
        body,
        typeof request.headers["x-twilio-signature"] === "string"
          ? request.headers["x-twilio-signature"]
          : Array.isArray(request.headers["x-twilio-signature"])
            ? request.headers["x-twilio-signature"][0]
            : undefined,
        config.twilioAuthToken
      )) {
        await recordAudit({
          actorId: null,
          actorRole: null,
          action: "sms.webhook.twilio.unauthenticated",
          targetType: "webhook",
          result: "failure",
          ipAddress: request.ip,
        });
        return reply.status(401).send({ error: "Unauthorized webhook" });
      }

      const { MessageSid, MessageStatus, ErrorCode, ErrorMessage } = body;
      const deliveryStatus = mapTwilioStatus(MessageStatus);
      if (!deliveryStatus) {
        return reply.status(400).send({ error: "Unknown delivery status" });
      }

      const delivery = await findDeliveryByProviderMessageId(MessageSid);
      if (!delivery) {
        await recordAudit({
          actorId: null,
          actorRole: null,
          action: "sms.webhook.twilio.unknown_message",
          targetType: "sms_delivery",
          targetId: MessageSid,
          result: "failure",
          metadata: { status: MessageStatus },
          ipAddress: request.ip,
        });
        return reply.status(404).send({ error: "Message not found" });
      }

      const now = new Date();
      const advanced = await recordDeliveryEvent({
        deliveryId: delivery.id,
        status: deliveryStatus,
        providerMessageId: MessageSid,
        now,
      });

      await recordAudit({
        actorId: null,
        actorRole: null,
        action: "sms.webhook.twilio.delivery_event",
        targetType: "sms_delivery",
        targetId: delivery.id,
        result: advanced ? "success" : "success",
        metadata: {
          registrationId: delivery.activation.registrationId,
          previousStatus: delivery.status,
          newStatus: deliveryStatus,
          errorCode: ErrorCode,
          errorMessage: ErrorMessage,
        },
        ipAddress: request.ip,
      });

      return reply.send({
        accepted: true,
        advanced,
        deliveryId: delivery.id,
        status: deliveryStatus,
      });
    }
  );
}

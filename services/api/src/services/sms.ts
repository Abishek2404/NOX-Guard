/**
 * SMS provider boundary.
 *
 * The rest of the backend only calls `getSmsProvider()`. Provider credentials
 * live in environment variables and never reach the mobile app.
 *
 * When no provider is configured the adapter is explicitly unavailable:
 * `isConfigured()` returns false and `send()` throws `SmsNotConfiguredError`.
 * Callers must surface that state honestly — SMS delivery is never simulated.
 *
 * Delivery states track the lifecycle of an outbound SMS:
 *   QUEUED   -> message waiting to be processed
 *   SUBMITTED -> provider accepted the API request
 *   ACCEPTED  -> alias for SUBMITTED (retained for backward compatibility)
 *   SENT      -> provider reports the message was sent to the carrier
 *   DELIVERED -> verified delivery receipt received from the provider webhook
 *   FAILED    -> provider confirms failure or retries are exhausted
 *   RETRYING  -> waiting to retry after a failure
 *   EXPIRED   -> message is no longer valid
 *   REVOKED   -> superseded by a reissue/resend
 *
 * HTTP 200 from the provider means SUBMITTED, not DELIVERED. Confirmed
 * delivery only comes through the provider webhook.
 */

import { createHmac, timingSafeEqual } from "crypto";
import { SmsDeliveryStatus } from "@prisma/client";
import { config } from "@/config/env";

export interface SmsSendInput {
  to: string;
  body: string;
}

export type SmsDeliveryState = SmsDeliveryStatus;

export interface SmsSendResult {
  provider: string;
  providerMessageId: string | null;
  /** The delivery state immediately after the send call. */
  deliveryState: SmsDeliveryState;
}

export interface SmsProvider {
  readonly name: string;
  isConfigured(): boolean;
  send(input: SmsSendInput): Promise<SmsSendResult>;
}

export class SmsNotConfiguredError extends Error {
  readonly code = "SMS_NOT_CONFIGURED";
  constructor() {
    super("SMS provider is not configured");
    this.name = "SmsNotConfiguredError";
  }
}

export class SmsProviderError extends Error {
  readonly code = "SMS_PROVIDER_ERROR";
  constructor(message: string) {
    super(message);
    this.name = "SmsProviderError";
  }
}

/** Provider used when no credentials exist. It never pretends to succeed. */
export class UnconfiguredSmsProvider implements SmsProvider {
  readonly name = "none";
  isConfigured(): boolean {
    return false;
  }
  async send(_input: SmsSendInput): Promise<SmsSendResult> {
    throw new SmsNotConfiguredError();
  }
}

export interface TwilioCredentials {
  accountSid: string;
  authToken: string;
  fromNumber: string;
}

export class TwilioSmsProvider implements SmsProvider {
  readonly name = "twilio";

  constructor(
    private readonly credentials: TwilioCredentials,
    private readonly fetchImpl: typeof fetch = fetch
  ) {}

  isConfigured(): boolean {
    return Boolean(
      this.credentials.accountSid &&
        this.credentials.authToken &&
        this.credentials.fromNumber
    );
  }

  async send(input: SmsSendInput): Promise<SmsSendResult> {
    if (!this.isConfigured()) throw new SmsNotConfiguredError();

    const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(
      this.credentials.accountSid
    )}/Messages.json`;

    const auth = Buffer.from(
      `${this.credentials.accountSid}:${this.credentials.authToken}`
    ).toString("base64");

    const body = new URLSearchParams({
      To: input.to,
      From: this.credentials.fromNumber,
      Body: input.body,
    });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: body.toString(),
        signal: controller.signal,
      });
    } catch (error) {
      throw new SmsProviderError(
        error instanceof Error && error.name === "AbortError"
          ? "SMS provider request timed out"
          : "SMS provider request failed"
      );
    } finally {
      clearTimeout(timeout);
    }

    if (!response.ok) {
      let detail = "";
      try {
        const payload = (await response.json()) as {
          code?: number | string;
          message?: string;
        };
        detail = [payload.code, payload.message].filter(Boolean).join(": ");
      } catch {
        // Non-JSON error body; the status is enough.
      }
      throw new SmsProviderError(
        `SMS provider rejected the message (HTTP ${response.status})${
          detail ? ` — ${detail}` : ""
        }`
      );
    }

    const payload = (await response.json()) as { sid?: string };
    return {
      provider: this.name,
      providerMessageId: payload.sid ?? null,
      // Twilio HTTP 200 means the message was submitted to Twilio's queue,
      // not that it was delivered to the handset.
      deliveryState: "SUBMITTED",
    };
  }
}

export interface Msg91Credentials {
  authKey: string;
  senderId: string;
  templateId?: string;
}

export class Msg91SmsProvider implements SmsProvider {
  readonly name = "msg91";

  constructor(
    private readonly credentials: Msg91Credentials,
    private readonly fetchImpl: typeof fetch = fetch
  ) {}

  isConfigured(): boolean {
    return Boolean(
      this.credentials.authKey && this.credentials.senderId
    );
  }

  /**
   * Format an Indian mobile number to E.164 (+91XXXXXXXXXX).
   * Accepts 10-digit numbers, numbers with or without +91/91 prefix.
   */
  private formatIndianNumber(to: string): string {
    const digits = to.replace(/\D/g, "");
    if (digits.startsWith("91") && digits.length === 12) {
      return `+${digits}`;
    }
    if (digits.length === 10) {
      return `+91${digits}`;
    }
    return `+${digits}`;
  }

  async send(input: SmsSendInput): Promise<SmsSendResult> {
    if (!this.isConfigured()) throw new SmsNotConfiguredError();

    const to = this.formatIndianNumber(input.to);

    // MSG91 v2 sendsms endpoint: https://api.msg91.com/api/v2/sendsms
    const url = "https://api.msg91.com/api/v2/sendsms";

    const body = JSON.stringify({
      sender: this.credentials.senderId,
      route: "4",
      country: "91",
      sms: [
        {
          message: input.body,
          to: [to],
        },
      ],
    });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: "POST",
        headers: {
          authkey: this.credentials.authKey,
          "Content-Type": "application/json",
        },
        body,
        signal: controller.signal,
      });
    } catch (error) {
      throw new SmsProviderError(
        error instanceof Error && error.name === "AbortError"
          ? "SMS provider request timed out"
          : "SMS provider request failed"
      );
    } finally {
      clearTimeout(timeout);
    }

    const responseText = await response.text();
    let payload: { type?: string; message?: string; request_id?: string };
    try {
      payload = JSON.parse(responseText);
    } catch {
      payload = {};
    }

    if (!response.ok) {
      throw new SmsProviderError(
        `SMS provider rejected the message (HTTP ${response.status})${
          payload.message ? ` — ${payload.message}` : ""
        }`
      );
    }

    // MSG91 returns type: "success" when the message is accepted for delivery.
    // This means SUBMITTED, not DELIVERED.
    const submitted = payload.type === "success" || response.ok;
    if (!submitted) {
      throw new SmsProviderError(
        `SMS provider rejected the message: ${payload.message ?? "unknown error"}`
      );
    }

    return {
      provider: this.name,
      providerMessageId: payload.request_id ?? null,
      deliveryState: "SUBMITTED",
    };
  }
}

let override: SmsProvider | null = null;

export function createSmsProviderFromConfig(): SmsProvider {
  if (config.smsProvider === "twilio") {
    return new TwilioSmsProvider({
      accountSid: config.twilioAccountSid,
      authToken: config.twilioAuthToken,
      fromNumber: config.twilioFromNumber,
    });
  }
  if (config.smsProvider === "msg91") {
    return new Msg91SmsProvider({
      authKey: config.msg91AuthKey,
      senderId: config.msg91SenderId,
      templateId: config.msg91TemplateId,
    });
  }
  return new UnconfiguredSmsProvider();
}

/** Resolve the configured adapter (or a test override). */
export function getSmsProvider(): SmsProvider {
  return override ?? createSmsProviderFromConfig();
}

export function isSmsConfigured(): boolean {
  return getSmsProvider().isConfigured();
}

/** Test-only hook. Pass null to restore configuration-based resolution. */
export function setSmsProviderForTesting(provider: SmsProvider | null): void {
  override = provider;
}

/**
 * Verify an MSG91 webhook signature.
 * MSG91 signs webhook requests with an HMAC-SHA256 of the body using the
 * configured webhook secret. The signature is sent in the `X-Msg91-Signature`
 * header.
 */
export function verifyMsg91WebhookSignature(
  body: string | Buffer,
  signature: string | null | undefined,
  secret: string
): boolean {
  if (!signature) return false;
  const expected = createHmac("sha256", secret)
    .update(body)
    .digest("hex");
  return safeEqualHex(expected, signature);
}

/** Verify a Twilio webhook signature. */
export function verifyTwilioWebhookSignature(
  url: string,
  params: Record<string, string>,
  signature: string | null | undefined,
  authToken: string | null
): boolean {
  if (!signature || !authToken) return false;

  // Twilio signature: HMAC-SHA1 of the sorted URL + params, base64-encoded.
  const sortedParams = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("");
  const data = url + sortedParams;
  const expected = createHmac("sha1", authToken)
    .update(data)
    .digest("base64");
  return safeEqualHex(
    Buffer.from(expected, "base64").toString("hex"),
    Buffer.from(signature, "base64").toString("hex")
  );
}

/** Timing-safe comparison of two hex strings. */
function safeEqualHex(a: string, b: string): boolean {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

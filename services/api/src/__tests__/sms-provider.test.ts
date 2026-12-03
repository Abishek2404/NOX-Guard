/**
 * Phase 8 SMS provider integration tests.
 *
 * Tests cover:
 *   - Successful provider submission
 *   - Provider rejection
 *   - Invalid API credentials
 *   - Network timeout
 *   - Webhook signature verification
 */

import { SmsSendResult } from "@/services/sms";
import {
  Msg91SmsProvider,
  TwilioSmsProvider,
  SmsNotConfiguredError,
  SmsProviderError,
  verifyMsg91WebhookSignature,
  verifyTwilioWebhookSignature,
} from "@/services/sms";

const mockFetch = (body: unknown, status = 200): jest.Mock => {
  return jest.fn(async () => new Response(JSON.stringify(body), { status, statusText: status === 200 ? "OK" : "Error" })) as unknown as jest.Mock;
};

describe("TwilioSmsProvider", () => {
  it("reports not configured when credentials are missing", () => {
    const provider = new TwilioSmsProvider({
      accountSid: "",
      authToken: "",
      fromNumber: "",
    });
    expect(provider.isConfigured()).toBe(false);
  });

  it("successfully submits a message and returns SUBMITTED state", async () => {
    const fetchMock = mockFetch({ sid: "SM1234567890abcdef" });
    const provider = new TwilioSmsProvider(
      {
        accountSid: "AC1234567890abcdef",
        authToken: "auth_token",
        fromNumber: "+15550000000",
      },
      fetchMock
    );

    const result = await provider.send({
      to: "+919876543210",
      body: "Test message",
    });

    expect(result).toEqual({
      provider: "twilio",
      providerMessageId: "SM1234567890abcdef",
      deliveryState: "SUBMITTED",
    });

    const [url, init] = (fetchMock as jest.Mock).mock.calls[0];
    expect(String(url)).toContain("/Accounts/AC1234567890abcdef/Messages.json");
    expect(init.method).toBe("POST");
  });

  it("surfaces provider rejection as an error", async () => {
    const fetchMock = mockFetch({ code: 21211, message: "Invalid 'To' format" }, 400);
    const provider = new TwilioSmsProvider(
      {
        accountSid: "AC1234567890abcdef",
        authToken: "auth_token",
        fromNumber: "+15550000000",
      },
      fetchMock
    );

    await expect(
      provider.send({ to: "invalid", body: "Test" })
    ).rejects.toMatchObject({ code: "SMS_PROVIDER_ERROR" });
  });

  it("surfaces network timeout as an error", async () => {
    const fetchMock = jest.fn(async () => {
      const err = new Error("AbortError") as Error & { name: string };
      err.name = "AbortError";
      throw err;
    }) as unknown as jest.Mock;
    const provider = new TwilioSmsProvider(
      {
        accountSid: "AC1234567890abcdef",
        authToken: "auth_token",
        fromNumber: "+15550000000",
      },
      fetchMock
    );

    await expect(
      provider.send({ to: "+919876543210", body: "Test" })
    ).rejects.toMatchObject({ code: "SMS_PROVIDER_ERROR" });
  });
});

describe("Msg91SmsProvider", () => {
  it("reports not configured when credentials are missing", () => {
    const provider = new Msg91SmsProvider({
      authKey: "",
      senderId: "",
    });
    expect(provider.isConfigured()).toBe(false);
  });

  it("formats Indian mobile numbers to E.164", async () => {
    const fetchMock = mockFetch({ type: "success", request_id: "req_123" });
    const provider = new Msg91SmsProvider(
      { authKey: "key123", senderId: "NOXGRD" },
      fetchMock
    );

    // 10-digit number
    await provider.send({ to: "9876543210", body: "Test" });
    const [, init10] = (fetchMock as jest.Mock).mock.calls[0];
    const body10 = JSON.parse(String(init10.body));
    expect(body10.sms[0].to).toEqual(["+919876543210"]);

    // Number with 91 prefix
    fetchMock.mockClear();
    await provider.send({ to: "919876543210", body: "Test" });
    const [, init12] = (fetchMock as jest.Mock).mock.calls[0];
    const body12 = JSON.parse(String(init12.body));
    expect(body12.sms[0].to).toEqual(["+919876543210"]);

    // Already E.164
    fetchMock.mockClear();
    await provider.send({ to: "+919876543210", body: "Test" });
    const [, initE164] = (fetchMock as jest.Mock).mock.calls[0];
    const bodyE164 = JSON.parse(String(initE164.body));
    expect(bodyE164.sms[0].to).toEqual(["+919876543210"]);
  });

  it("successfully submits a message via MSG91", async () => {
    const fetchMock = mockFetch({ type: "success", request_id: "req_123" });
    const provider = new Msg91SmsProvider(
      { authKey: "key123", senderId: "NOXGRD" },
      fetchMock
    );

    const result = await provider.send({
      to: "+919876543210",
      body: "Test message",
    });

    expect(result).toEqual({
      provider: "msg91",
      providerMessageId: "req_123",
      deliveryState: "SUBMITTED",
    });

    const [url, init] = (fetchMock as jest.Mock).mock.calls[0];
    expect(String(url)).toBe("https://api.msg91.com/api/v2/sendsms");
    expect(init.method).toBe("POST");
    expect(init.headers.authkey).toBe("key123");
  });

  it("surfaces provider rejection as an error", async () => {
    const fetchMock = mockFetch({ type: "error", message: "Invalid auth key" }, 401);
    const provider = new Msg91SmsProvider(
      { authKey: "invalid_key", senderId: "NOXGRD" },
      fetchMock
    );

    await expect(
      provider.send({ to: "+919876543210", body: "Test" })
    ).rejects.toMatchObject({ code: "SMS_PROVIDER_ERROR" });
  });

  it("surfaces network timeout as an error", async () => {
    const fetchMock = jest.fn(async () => {
      const err = new Error("AbortError") as Error & { name: string };
      err.name = "AbortError";
      throw err;
    }) as unknown as jest.Mock;
    const provider = new Msg91SmsProvider(
      { authKey: "key123", senderId: "NOXGRD" },
      fetchMock
    );

    await expect(
      provider.send({ to: "+919876543210", body: "Test" })
    ).rejects.toMatchObject({ code: "SMS_PROVIDER_ERROR" });
  });
});

describe("SmsProviderError", () => {
  it("has the correct error code", () => {
    const err = new SmsProviderError("Something went wrong");
    expect(err.code).toBe("SMS_PROVIDER_ERROR");
    expect(err.message).toBe("Something went wrong");
  });
});

describe("SmsNotConfiguredError", () => {
  it("has the correct error code", () => {
    const err = new SmsNotConfiguredError();
    expect(err.code).toBe("SMS_NOT_CONFIGURED");
    expect(err.message).toBe("SMS provider is not configured");
  });
});

describe("Webhook signature verification", () => {
  describe("MSG91", () => {
    const secret = "msg91_webhook_secret";

    it("verifies a valid HMAC-SHA256 signature", () => {
      const body = '{"messageId":"msg_123","status":"delivered"}';
      const hmac = require("crypto")
        .createHmac("sha256", secret)
        .update(body)
        .digest("hex");
      expect(verifyMsg91WebhookSignature(body, hmac, secret)).toBe(true);
    });

    it("rejects a missing signature", () => {
      const body = '{"messageId":"msg_123","status":"delivered"}';
      expect(verifyMsg91WebhookSignature(body, undefined, secret)).toBe(false);
      expect(verifyMsg91WebhookSignature(body, null, secret)).toBe(false);
    });

    it("rejects an invalid signature", () => {
      const body = '{"messageId":"msg_123","status":"delivered"}';
      expect(verifyMsg91WebhookSignature(body, "invalid_sig", secret)).toBe(
        false
      );
    });
  });

  describe("Twilio", () => {
    const authToken = "twilio_auth_token";

    it("verifies a valid HMAC-SHA1 signature", () => {
      const url = "https://example.com/webhooks/sms/twilio";
      const params = {
        MessageSid: "SM123",
        MessageStatus: "delivered",
        To: "+919876543210",
        From: "+15550000000",
      };
      const sortedParams = Object.keys(params)
        .sort()
        .map((key) => `${key}=${params[key]}`)
        .join("");
      const data = url + sortedParams;
      const signature = require("crypto")
        .createHmac("sha1", authToken)
        .update(data)
        .digest("base64");
      expect(verifyTwilioWebhookSignature(url, params, signature, authToken)).toBe(
        true
      );
    });

    it("rejects a missing signature", () => {
      expect(
        verifyTwilioWebhookSignature(
          "https://example.com/webhook",
          { MessageSid: "SM123" },
          undefined,
          authToken
        )
      ).toBe(false);
    });

    it("rejects when the auth token is missing", () => {
      expect(
        verifyTwilioWebhookSignature(
          "https://example.com/webhook",
          { MessageSid: "SM123" },
          "some_sig",
          null
        )
      ).toBe(false);
    });
  });
});

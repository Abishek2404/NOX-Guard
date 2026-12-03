/**
 * Backend configuration for NOX Guard.
 * All secrets come from environment variables. Never hardcode secrets.
 */

export function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

const jwtSecret = required("JWT_SECRET");
const identifierHashSecret =
  process.env.IDENTIFIER_HASH_SECRET || jwtSecret;

export const config = {
  port: Number(process.env.PORT || 3333),
  nodeEnv: process.env.NODE_ENV || "development",
  databaseUrl: required("DATABASE_URL"),
  resendApiKey: required("RESEND_API_KEY"),
  emailFrom: required("EMAIL_FROM"),
  appBaseUrl: required("APP_BASE_URL"),
  evidenceStorageBucket: required("EVIDENCE_STORAGE_BUCKET"),
  evidenceStorageRegion: process.env.EVIDENCE_STORAGE_REGION || "us-east-1",
  evidenceStorageAccessKey: required("EVIDENCE_STORAGE_ACCESS_KEY"),
  evidenceStorageSecretKey: required("EVIDENCE_STORAGE_SECRET_KEY"),
  bcryptSaltRounds: Number(process.env.BCRYPT_SALT_ROUNDS || 12),
  jwtSecret,
  /**
   * Key used to derive non-reversible hashes of sensitive device identifiers
   * (IMEI/serial). Falls back to JWT_SECRET so existing deployments keep
   * working, but a dedicated value is recommended.
   */
  identifierHashSecret,
  /**
   * Key for activation-ID and OTP hashes. Falls back to the identifier secret,
   * then to JWT_SECRET. A dedicated value is recommended.
   */
  activationHashSecret:
    process.env.ACTIVATION_HASH_SECRET || identifierHashSecret,
  /**
   * SMS provider adapter selection. "none" (the default) is an explicit
   * not-configured provider: the backend reports that SMS is unavailable and
   * never fakes delivery.
   */
  smsProvider: (process.env.SMS_PROVIDER || "none").toLowerCase(),
  twilioAccountSid: process.env.TWILIO_ACCOUNT_SID || "",
  twilioAuthToken: process.env.TWILIO_AUTH_TOKEN || "",
  twilioFromNumber: process.env.TWILIO_FROM_NUMBER || "",
  /** MSG91 SMS provider configuration. */
  msg91AuthKey: process.env.MSG91_AUTH_KEY || "",
  msg91SenderId: process.env.MSG91_SENDER_ID || "",
  msg91TemplateId: process.env.MSG91_TEMPLATE_ID || "",
  /** Webhook secret for verifying SMS delivery webhook signatures. */
  smsWebhookSecret: process.env.SMS_WEBHOOK_SECRET || "",
  /** Defaults used when the ActivationSettings row is first created. */
  activationDefaults: {
    delayMinutes: Math.max(0, Number(process.env.ACTIVATION_DELAY_MINUTES ?? 240)),
    activationTtlMinutes: Math.max(
      5,
      Number(process.env.ACTIVATION_TTL_MINUTES ?? 1440)
    ),
    otpTtlMinutes: Math.max(2, Number(process.env.OTP_TTL_MINUTES ?? 10)),
    maxOtpAttempts: Math.max(1, Number(process.env.OTP_MAX_ATTEMPTS ?? 5)),
    maxSmsAttempts: Math.max(1, Number(process.env.SMS_MAX_ATTEMPTS ?? 3)),
  },
  rateLimitMax: Number(process.env.RATE_LIMIT_MAX || 100),
  rateLimitTimeWindow: Number(process.env.RATE_LIMIT_TIME_WINDOW || 60000),
};

/**
 * Test environment. Sets safe placeholder values so importing the app does not
 * fail on required environment variables. No real secrets are used.
 */

process.env.NODE_ENV = "test";
process.env.DATABASE_URL =
  process.env.DATABASE_URL ||
  "postgresql://test:test@localhost:5432/nox_guard_test";
process.env.RESEND_API_KEY = process.env.RESEND_API_KEY || "re_test_key";
process.env.EMAIL_FROM = process.env.EMAIL_FROM || "test@example.com";
process.env.APP_BASE_URL = process.env.APP_BASE_URL || "http://localhost:3333";
process.env.EVIDENCE_STORAGE_BUCKET =
  process.env.EVIDENCE_STORAGE_BUCKET || "test-bucket";
process.env.EVIDENCE_STORAGE_ACCESS_KEY =
  process.env.EVIDENCE_STORAGE_ACCESS_KEY || "test-access-key";
process.env.EVIDENCE_STORAGE_SECRET_KEY =
  process.env.EVIDENCE_STORAGE_SECRET_KEY || "test-secret-key";
process.env.JWT_SECRET =
  process.env.JWT_SECRET || "test-jwt-secret-do-not-use-in-production";

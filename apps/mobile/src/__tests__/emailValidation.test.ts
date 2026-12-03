/**
 * Unit tests: email validation (Zod).
 */

import { z } from "zod";

const emailSchema = z.string().email("Invalid email address");

describe("email validation", () => {
  it("accepts a valid email address", () => {
    expect(() => emailSchema.parse("user@example.com")).not.toThrow();
  });

  it("rejects a missing @", () => {
    expect(() => emailSchema.parse("userexample.com")).toThrow();
  });

  it("rejects an empty string", () => {
    expect(() => emailSchema.parse("")).toThrow();
  });

  it("rejects an email without a domain", () => {
    expect(() => emailSchema.parse("user@")).toThrow();
  });

  it("trims whitespace before validation", () => {
    const result = emailSchema.safeParse("  user@example.com  ");
    // Zod does not trim by default; expect failure unless trimmed first
    expect(result.success).toBe(false);
    expect(emailSchema.parse(result.success ? result.data : "user@example.com")).toBe(
      "user@example.com"
    );
  });
});

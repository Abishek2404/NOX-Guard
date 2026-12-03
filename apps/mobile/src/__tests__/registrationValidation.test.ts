/**
 * Unit tests: client-side registration form validation.
 */

import {
  isValidImei,
  isValidSerial,
  normalizeIdentifier,
  validateRegistrationForm,
  type RegistrationFormValues,
} from "@/utils/registrationValidation";

const validValues: RegistrationFormValues = {
  customerName: "Asha Rao",
  customerPhone: "+91 98765 43210",
  customerEmail: "",
  customerAddress: "",
  deviceManufacturer: "Samsung",
  deviceModel: "Galaxy S23",
  deviceOsVersion: "14",
  identifierKind: "IMEI",
  identifier: "356938035643809",
  consentAccepted: true,
};

describe("registration form validation", () => {
  it("accepts a complete form", () => {
    const result = validateRegistrationForm(validValues);
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual({});
  });

  it("requires the customer name", () => {
    const result = validateRegistrationForm({ ...validValues, customerName: " " });
    expect(result.valid).toBe(false);
    expect(result.errors.customerName).toBeDefined();
  });

  it("rejects an invalid phone number", () => {
    const result = validateRegistrationForm({ ...validValues, customerPhone: "abc" });
    expect(result.errors.customerPhone).toBeDefined();
  });

  it("rejects an invalid optional email", () => {
    const result = validateRegistrationForm({
      ...validValues,
      customerEmail: "not-an-email",
    });
    expect(result.errors.customerEmail).toBeDefined();
  });

  it("requires consent", () => {
    const result = validateRegistrationForm({
      ...validValues,
      consentAccepted: false,
    });
    expect(result.valid).toBe(false);
    expect(result.errors.consentAccepted).toBeDefined();
  });

  it("validates IMEI length", () => {
    expect(isValidImei("356938035643809")).toBe(true);
    expect(isValidImei("35693803564380")).toBe(false);
    const result = validateRegistrationForm({
      ...validValues,
      identifier: "12345",
    });
    expect(result.errors.identifier).toBeDefined();
  });

  it("validates serial numbers and normalizes input", () => {
    expect(isValidSerial("SN-123456")).toBe(true);
    expect(isValidSerial("AB1")).toBe(false);
    expect(normalizeIdentifier(" sn-123 456 ")).toBe("SN123456");

    const result = validateRegistrationForm({
      ...validValues,
      identifierKind: "SERIAL",
      identifier: "AB1",
    });
    expect(result.errors.identifier).toBeDefined();
  });
});

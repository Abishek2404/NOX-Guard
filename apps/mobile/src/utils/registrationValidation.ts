/**
 * Client-side validation for the salesperson registration form.
 *
 * This mirrors the backend rules for fast feedback only. The backend re-validates
 * every field; client checks are never treated as authorization.
 */

export type IdentifierKind = "IMEI" | "SERIAL";

export interface RegistrationFormValues {
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  customerAddress: string;
  deviceManufacturer: string;
  deviceModel: string;
  deviceOsVersion: string;
  identifierKind: IdentifierKind;
  identifier: string;
  consentAccepted: boolean;
}

export type RegistrationFieldErrors = Partial<
  Record<keyof RegistrationFormValues, string>
>;

export function normalizeIdentifier(value: string): string {
  return value.replace(/[\s-]/g, "").toUpperCase();
}

export function isValidImei(value: string): boolean {
  return /^\d{15}$/.test(normalizeIdentifier(value));
}

export function isValidSerial(value: string): boolean {
  return /^[A-Z0-9]{6,32}$/.test(normalizeIdentifier(value));
}

export function validateRegistrationForm(
  values: RegistrationFormValues
): { valid: boolean; errors: RegistrationFieldErrors } {
  const errors: RegistrationFieldErrors = {};

  if (values.customerName.trim().length < 2) {
    errors.customerName = "Enter the customer's full name.";
  }

  const phone = values.customerPhone.trim();
  if (!/^\+?[0-9][0-9 ()-]{6,19}$/.test(phone)) {
    errors.customerPhone = "Enter a valid phone number.";
  }

  if (
    values.customerEmail.trim() &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.customerEmail.trim())
  ) {
    errors.customerEmail = "Enter a valid email address or leave it empty.";
  }

  if (values.deviceManufacturer.trim().length < 2) {
    errors.deviceManufacturer = "Enter the device manufacturer.";
  }

  if (values.deviceModel.trim().length < 1) {
    errors.deviceModel = "Enter the device model.";
  }

  if (!values.identifier.trim()) {
    errors.identifier =
      values.identifierKind === "IMEI"
        ? "Enter the device IMEI."
        : "Enter the device serial number.";
  } else if (
    values.identifierKind === "IMEI" &&
    !isValidImei(values.identifier)
  ) {
    errors.identifier = "IMEI must be exactly 15 digits.";
  } else if (
    values.identifierKind === "SERIAL" &&
    !isValidSerial(values.identifier)
  ) {
    errors.identifier = "Serial number must be 6–32 letters or digits.";
  }

  if (!values.consentAccepted) {
    errors.consentAccepted =
      "Record the customer's consent before submitting.";
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

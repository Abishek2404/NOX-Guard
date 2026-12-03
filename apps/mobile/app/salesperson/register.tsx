/**
 * Salesperson — register a customer and their device (Phase 2).
 *
 * The form captures the customer's consent explicitly. Device identifiers are
 * sent once over HTTPS and stored by the backend only as a keyed hash; the app
 * never receives them back.
 */

import { useMemo, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { NoxText, PrimaryButton, SecondaryButton } from "@/components";
import { useSessionStore } from "@/stores/sessionStore";
import { salespersonApi } from "@/services/registrationsApi";
import { ApiError } from "@/services/api";
import {
  validateRegistrationForm,
  type IdentifierKind,
  type RegistrationFormValues,
} from "@/utils/registrationValidation";
import {
  REGISTRATION_CONSENT_TEXT,
  REGISTRATION_CONSENT_VERSION,
} from "@nox-guard/shared";
import { theme } from "@/utils/theme";

const { colors, spacing, radius, typography } = theme;

const EMPTY: RegistrationFormValues = {
  customerName: "",
  customerPhone: "",
  customerEmail: "",
  customerAddress: "",
  deviceManufacturer: "",
  deviceModel: "",
  deviceOsVersion: "",
  identifierKind: "IMEI",
  identifier: "",
  consentAccepted: false,
};

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  error,
  keyboardType,
  secure,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  error?: string;
  keyboardType?: "default" | "email-address" | "phone-pad" | "number-pad";
  secure?: boolean;
}) {
  return (
    <View style={styles.field}>
      <NoxText variant="caption" color={colors.textMuted} style={styles.label}>
        {label}
      </NoxText>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        keyboardType={keyboardType ?? "default"}
        secureTextEntry={secure}
        autoCapitalize={keyboardType === "email-address" ? "none" : "sentences"}
        autoCorrect={false}
        style={[styles.input, error ? styles.inputError : null]}
      />
      {error ? (
        <NoxText variant="caption" color={colors.error}>
          {error}
        </NoxText>
      ) : null}
    </View>
  );
}

export default function RegisterCustomer() {
  const router = useRouter();
  const { token, user, logout } = useSessionStore();
  const [values, setValues] = useState<RegistrationFormValues>(EMPTY);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const validation = useMemo(() => validateRegistrationForm(values), [values]);

  const set = <K extends keyof RegistrationFormValues>(
    key: K,
    value: RegistrationFormValues[K]
  ) => setValues((current) => ({ ...current, [key]: value }));

  const showError = (key: keyof RegistrationFormValues) =>
    submitted ? validation.errors[key] : undefined;

  const handleSubmit = async () => {
    setSubmitted(true);
    setServerError(null);

    if (!validation.valid || !token) return;

    setSubmitting(true);
    try {
      const { registration } = await salespersonApi.create(token, {
        customerName: values.customerName.trim(),
        customerPhone: values.customerPhone.trim(),
        customerEmail: values.customerEmail.trim() || undefined,
        customerAddress: values.customerAddress.trim() || undefined,
        deviceManufacturer: values.deviceManufacturer.trim(),
        deviceModel: values.deviceModel.trim(),
        deviceOsVersion: values.deviceOsVersion.trim() || undefined,
        imei: values.identifierKind === "IMEI" ? values.identifier.trim() : undefined,
        serialNumber:
          values.identifierKind === "SERIAL" ? values.identifier.trim() : undefined,
        consentAccepted: true,
        consentVersion: REGISTRATION_CONSENT_VERSION,
      });

      setValues(EMPTY);
      setSubmitted(false);

      Alert.alert(
        "Registration submitted",
        `Reference ${registration.reference}. Status: Submitted. SMS/OTP activation is not part of this phase.`,
        [
          {
            text: "View registration",
            onPress: () =>
              router.replace(`/salesperson/registrations/${registration.id}`),
          },
        ]
      );
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        await logout();
        router.replace("/login");
        return;
      }
      setServerError(
        error instanceof Error
          ? error.message
          : "Could not submit the registration. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <View style={styles.headerText}>
            <NoxText variant="h1">New registration</NoxText>
            <NoxText variant="small" color={colors.textSecondary}>
              {user?.shopName || user?.salespersonId || "Salesperson"}
            </NoxText>
          </View>
          <SecondaryButton title="Cancel" onPress={() => router.back()} />
        </View>

        <View style={styles.card}>
          <NoxText variant="h3" style={styles.cardTitle}>
            Customer
          </NoxText>
          <Field
            label="FULL NAME *"
            value={values.customerName}
            onChangeText={(v) => set("customerName", v)}
            placeholder="Customer name"
            error={showError("customerName")}
          />
          <Field
            label="PHONE *"
            value={values.customerPhone}
            onChangeText={(v) => set("customerPhone", v)}
            placeholder="+91 98765 43210"
            keyboardType="phone-pad"
            error={showError("customerPhone")}
          />
          <Field
            label="EMAIL (OPTIONAL)"
            value={values.customerEmail}
            onChangeText={(v) => set("customerEmail", v)}
            placeholder="customer@example.com"
            keyboardType="email-address"
            error={showError("customerEmail")}
          />
          <Field
            label="ADDRESS (OPTIONAL)"
            value={values.customerAddress}
            onChangeText={(v) => set("customerAddress", v)}
            placeholder="City / address"
          />
        </View>

        <View style={styles.card}>
          <NoxText variant="h3" style={styles.cardTitle}>
            Device
          </NoxText>
          <Field
            label="MANUFACTURER *"
            value={values.deviceManufacturer}
            onChangeText={(v) => set("deviceManufacturer", v)}
            placeholder="Samsung, Google, Xiaomi…"
            error={showError("deviceManufacturer")}
          />
          <Field
            label="MODEL *"
            value={values.deviceModel}
            onChangeText={(v) => set("deviceModel", v)}
            placeholder="Galaxy S23, Pixel 8…"
            error={showError("deviceModel")}
          />
          <Field
            label="ANDROID VERSION (OPTIONAL)"
            value={values.deviceOsVersion}
            onChangeText={(v) => set("deviceOsVersion", v)}
            placeholder="14"
          />

          <NoxText variant="caption" color={colors.textMuted} style={styles.label}>
            IDENTIFIER TYPE *
          </NoxText>
          <View style={styles.chips}>
            {(["IMEI", "SERIAL"] as IdentifierKind[]).map((kind) => {
              const active = values.identifierKind === kind;
              return (
                <TouchableOpacity
                  key={kind}
                  onPress={() => set("identifierKind", kind)}
                  style={[styles.chip, active && styles.chipActive]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                >
                  <NoxText
                    variant="small"
                    color={active ? colors.textOnAccent : colors.textSecondary}
                  >
                    {kind === "IMEI" ? "IMEI" : "Serial number"}
                  </NoxText>
                </TouchableOpacity>
              );
            })}
          </View>

          <Field
            label={values.identifierKind === "IMEI" ? "IMEI (15 DIGITS) *" : "SERIAL NUMBER *"}
            value={values.identifier}
            onChangeText={(v) => set("identifier", v)}
            placeholder={values.identifierKind === "IMEI" ? "356938035643809" : "SN123456789"}
            keyboardType={values.identifierKind === "IMEI" ? "number-pad" : "default"}
            error={showError("identifier")}
          />
          <NoxText variant="caption" color={colors.textMuted}>
            Stored only as a non-reversible hash. Only the last four characters
            are shown later.
          </NoxText>
        </View>

        <View style={styles.card}>
          <NoxText variant="h3" style={styles.cardTitle}>
            Consent
          </NoxText>
          <NoxText variant="small" color={colors.textSecondary} style={styles.consentText}>
            {REGISTRATION_CONSENT_TEXT}
          </NoxText>
          <TouchableOpacity
            onPress={() => set("consentAccepted", !values.consentAccepted)}
            style={styles.consentRow}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: values.consentAccepted }}
          >
            <View
              style={[
                styles.checkbox,
                values.consentAccepted && styles.checkboxChecked,
              ]}
            >
              {values.consentAccepted ? (
                <NoxText variant="caption" color={colors.textOnAccent}>
                  ✓
                </NoxText>
              ) : null}
            </View>
            <NoxText variant="small" color={colors.textPrimary} style={styles.consentLabel}>
              The customer is present and consents to this registration.
            </NoxText>
          </TouchableOpacity>
          {showError("consentAccepted") ? (
            <NoxText variant="caption" color={colors.error}>
              {validation.errors.consentAccepted}
            </NoxText>
          ) : null}
        </View>

        {serverError ? (
          <NoxText variant="small" color={colors.error} style={styles.serverError}>
            {serverError}
          </NoxText>
        ) : null}

        <PrimaryButton
          title={submitting ? "Submitting…" : "Submit registration"}
          onPress={handleSubmit}
          loading={submitting}
          disabled={submitting}
        />
        <NoxText variant="caption" color={colors.textMuted} style={styles.footer}>
          New registrations are recorded as “Submitted”. No SMS is sent and no
          device is marked active in this phase.
        </NoxText>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: {
    padding: spacing.xl,
    paddingTop: Platform.OS === "android" ? 24 : 48,
    paddingBottom: spacing.xxxl,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    marginBottom: spacing.xl,
  },
  headerText: { flex: 1 },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.xl,
    marginBottom: spacing.xl,
  },
  cardTitle: { marginBottom: spacing.lg },
  field: { marginBottom: spacing.lg },
  label: { marginBottom: spacing.xs, letterSpacing: 0.5 },
  input: {
    backgroundColor: colors.surfaceInput,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    color: colors.textPrimary,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    fontSize: typography.body.fontSize,
    marginBottom: spacing.xs,
  },
  inputError: { borderColor: colors.error },
  chips: { flexDirection: "row", gap: spacing.sm, marginBottom: spacing.lg },
  chip: {
    flex: 1,
    alignItems: "center",
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceInput,
  },
  chipActive: {
    backgroundColor: colors.accentPurple,
    borderColor: colors.accentPurple,
  },
  consentText: { marginBottom: spacing.lg },
  consentRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.borderFocus,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceInput,
  },
  checkboxChecked: {
    backgroundColor: colors.accentPurple,
    borderColor: colors.accentPurple,
  },
  consentLabel: { flex: 1 },
  serverError: { marginBottom: spacing.md },
  footer: { marginTop: spacing.lg, textAlign: "center" },
});

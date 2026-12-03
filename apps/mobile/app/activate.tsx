/**
 * Customer device activation (Phase 3).
 *
 * Two backend-verified steps:
 *   1. the activation ID printed/received by SMS,
 *   2. a one-time code sent to the phone number already registered by the
 *      salesperson.
 *
 * The screen never decides whether activation succeeded. It shows exactly what
 * the backend reported, including the honest "SMS not configured" state, and
 * never receives customer details before the code is verified.
 */

import { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import {
  NoxText,
  PrimaryButton,
  SecondaryButton,
} from "@/components";
import { useSessionStore } from "@/stores/sessionStore";
import {
  ActivationApiError,
  activationApi,
  activationErrorMessage,
  type ActivationFailureCode,
} from "@/services/activationApi";
import {
  formatActivationIdInput,
  isPlausibleActivationId,
  sanitizeOtpInput,
} from "@/utils/activationInput";
import type {
  CustomerRegistration,
  StartActivationResponse,
} from "@nox-guard/shared";
import { theme } from "@/utils/theme";

const { colors, spacing, radius, typography } = theme;

type Step =
  | { name: "id" }
  | { name: "otp"; challenge: StartActivationResponse }
  | { name: "password"; challengeId: string }
  | {
      name: "done";
      registration: CustomerRegistration;
      deviceId: string;
    };

interface UiError {
  message: string;
  code: ActivationFailureCode;
  /** Terminal errors ask the customer to contact support / restart. */
  terminal: boolean;
}

function toUiError(error: unknown): UiError {
  if (error instanceof ActivationApiError) {
    return {
      message: activationErrorMessage(error.code, error.message),
      code: error.code,
      terminal: [
        "ACTIVATION_EXPIRED",
        "ACTIVATION_REVOKED",
        "ACTIVATION_REJECTED",
        "ACTIVATION_CONSUMED",
        "SMS_NOT_CONFIGURED",
      ].includes(error.code),
    };
  }
  const message =
    error instanceof Error
      ? error.message
      : "Unable to reach NOX Guard. Check your connection and try again.";
  return { message, code: "UNKNOWN", terminal: false };
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export default function ActivateScreen() {
  const router = useRouter();
  const { token, user } = useSessionStore();

  const [step, setStep] = useState<Step>({ name: "id" });
  const [activationInput, setActivationInput] = useState("");
  const [otp, setOtp] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<UiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [attemptsRemaining, setAttemptsRemaining] = useState<number | null>(null);

  useEffect(() => {
    if (!token || !user) {
      router.replace("/login");
      return;
    }
    if (user.role !== "CUSTOMER") {
      router.replace("/");
    }
  }, [router, token, user]);

  const requestCode = async () => {
    if (!token || busy) return;
    const activationId = activationInput;
    if (!isPlausibleActivationId(activationId)) {
      setError({
        message:
          "Enter the full activation ID from your SMS or device card. It starts with NXACT.",
        code: "ACTIVATION_INVALID",
        terminal: false,
      });
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const challenge = await activationApi.start(token, activationId);
      setStep({ name: "otp", challenge });
      setAttemptsRemaining(challenge.attemptsRemaining);
      setOtp("");
      setNotice(
        `We sent a 6-digit code to ${challenge.phoneMasked}. It expires at ${formatTime(
          challenge.otpExpiresAt
        )}.`
      );
    } catch (err) {
      setError(toUiError(err));
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async () => {
    if (!token || busy || step.name !== "otp") return;
    if (otp.length !== 6) {
      setError({
        message: "Enter the 6-digit code from the SMS.",
        code: "OTP_INVALID",
        terminal: false,
      });
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const result = await activationApi.verify(
        token,
        step.challenge.challengeId,
        otp
      );
      if (result.requiresPassword) {
        // OTP verified, activation not yet completed. Customer must set a password.
        setStep({ name: "password", challengeId: step.challenge.challengeId });
        setNotice(
          "Verification code accepted. Create a password to complete activation."
        );
      } else {
        setStep({
          name: "done",
          registration: result.registration!,
          deviceId: result.deviceId!,
        });
      }
    } catch (err) {
      const uiError = toUiError(err);
      setError(uiError);
      if (err instanceof ActivationApiError && err.attemptsRemaining !== undefined) {
        setAttemptsRemaining(err.attemptsRemaining);
      } else if (uiError.code === "OTP_INVALID" && attemptsRemaining !== null) {
        setAttemptsRemaining(Math.max(0, attemptsRemaining - 1));
      }
    } finally {
      setBusy(false);
    }
  };

  const completeActivation = async () => {
    if (!token || busy || step.name !== "password") return;
    if (password.length < 8) {
      setError({
        message: "Password must be at least 8 characters.",
        code: "OTP_INVALID",
        terminal: false,
      });
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const result = await activationApi.verify(
        token,
        step.challengeId,
        otp,
        password
      );
      setStep({
        name: "done",
        registration: result.registration!,
        deviceId: result.deviceId!,
      });
    } catch (err) {
      const uiError = toUiError(err);
      setError(uiError);
    } finally {
      setBusy(false);
    }
  };

  const startOver = () => {
    setStep({ name: "id" });
    setOtp("");
    setPassword("");
    setError(null);
    setNotice(null);
    setAttemptsRemaining(null);
  };

  const header = (
    <View style={styles.header}>
      <SecondaryButton title="Back" onPress={() => router.back()} />
      <NoxText variant="h1" style={styles.title}>
        Activate a device
      </NoxText>
      <NoxText variant="small" color={colors.textSecondary}>
        Link the device registered by your NOX Guard salesperson to this account.
      </NoxText>
    </View>
  );

  if (step.name === "done") {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        {header}
        <View style={[styles.card, styles.successCard]}>
          <NoxText variant="h3">Device activated</NoxText>
          <NoxText variant="small" color={colors.textSecondary} style={styles.paragraph}>
            {step.registration.deviceManufacturer}{" "}
            {step.registration.deviceModel} is now linked to your account.
          </NoxText>
          <NoxText variant="caption" color={colors.textMuted}>
            Registration {step.registration.reference}
          </NoxText>
          <NoxText variant="caption" color={colors.textMuted}>
            Device ID {step.deviceId}
          </NoxText>
        </View>
        <PrimaryButton
          title="Go to protection dashboard"
          onPress={() => router.replace("/customer")}
        />
      </ScrollView>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {header}

        {error ? (
          <View style={[styles.banner, { borderColor: colors.error }]}>
            <NoxText variant="small" color={colors.error}>
              {error.message}
            </NoxText>
            {error.code === "SMS_NOT_CONFIGURED" ? (
              <NoxText variant="caption" color={colors.textMuted} style={styles.bannerNote}>
                The server has no SMS provider configured, so NOX Guard will not
                pretend a code was sent. Your salesperson can give you the
                activation ID, but verification still requires SMS.
              </NoxText>
            ) : null}
          </View>
        ) : null}

        {notice ? (
          <View style={[styles.banner, { borderColor: colors.info }]}>
            <NoxText variant="small" color={colors.accentBlue}>
              {notice}
            </NoxText>
          </View>
        ) : null}

        {step.name === "id" ? (
          <View style={styles.card}>
            <NoxText variant="h3" style={styles.cardTitle}>
              Step 1 · Activation ID
            </NoxText>
            <NoxText variant="small" color={colors.textSecondary} style={styles.paragraph}>
              Enter the ID from the SMS or the card supplied with your device.
            </NoxText>

            <NoxText variant="caption" color={colors.textMuted} style={styles.label}>
              ACTIVATION ID
            </NoxText>
            <TextInput
              value={activationInput}
              onChangeText={(value) => {
                setActivationInput(formatActivationIdInput(value));
                setError(null);
              }}
              autoCapitalize="characters"
              autoCorrect={false}
              placeholder="NXACT-XXXX-XXXX-XXXX-XXXX"
              placeholderTextColor={colors.textMuted}
              style={styles.input}
              editable={!busy}
              maxLength={24}
            />

            <PrimaryButton
              title="Send verification code"
              onPress={requestCode}
              loading={busy}
              disabled={!isPlausibleActivationId(activationInput)}
            />
            <NoxText variant="caption" color={colors.textMuted} style={styles.help}>
              The code is sent only to the phone number registered when the device
              was purchased. Never share your activation ID or SMS code.
            </NoxText>
          </View>
        ) : step.name === "password" ? (
          <View style={styles.card}>
            <NoxText variant="h3" style={styles.cardTitle}>
              Step 3 · Create Password
            </NoxText>
            <NoxText variant="small" color={colors.textSecondary} style={styles.paragraph}>
              Create a password for your NOX Guard account. This password will be
              used to sign in and access your protected devices.
            </NoxText>

            <NoxText variant="caption" color={colors.textMuted} style={styles.label}>
              PASSWORD
            </NoxText>
            <TextInput
              value={password}
              onChangeText={(value) => {
                setPassword(value);
                setError(null);
              }}
              secureTextEntry
              placeholder="Create a password (min 8 chars)"
              placeholderTextColor={colors.textMuted}
              style={styles.input}
              editable={!busy}
              maxLength={128}
            />

            <PrimaryButton
              title="Complete activation"
              onPress={completeActivation}
              loading={busy}
              disabled={password.length < 8}
            />

            <NoxText variant="caption" color={colors.textMuted} style={styles.help}>
              NOX Guard staff never ask for your password. Keep it private.
            </NoxText>
          </View>
        ) : (
          <View style={styles.card}>
            <NoxText variant="h3" style={styles.cardTitle}>
              Step 2 · Verification code
            </NoxText>
            <NoxText variant="small" color={colors.textSecondary} style={styles.paragraph}>
              Enter the 6-digit code sent to {step.challenge.phoneMasked}.
            </NoxText>

            <NoxText variant="caption" color={colors.textMuted} style={styles.label}>
              CODE
            </NoxText>
            <TextInput
              value={otp}
              onChangeText={(value) => {
                setOtp(sanitizeOtpInput(value));
                setError(null);
              }}
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete="sms-otp"
              placeholder="123456"
              placeholderTextColor={colors.textMuted}
              style={[styles.input, styles.otpInput]}
              editable={!busy}
              maxLength={6}
              onSubmitEditing={verifyCode}
            />

            <PrimaryButton
              title="Verify code"
              onPress={verifyCode}
              loading={busy}
              disabled={otp.length !== 6}
            />

            {attemptsRemaining !== null ? (
              <NoxText variant="caption" color={colors.textMuted} style={styles.help}>
                {attemptsRemaining} attempt{attemptsRemaining === 1 ? "" : "s"} remaining.
              </NoxText>
            ) : null}

            <View style={styles.rowButtons}>
              <SecondaryButton
                title="Resend code"
                onPress={requestCode}
                disabled={busy}
                style={styles.rowButton}
              />
              <SecondaryButton
                title="Use a different ID"
                onPress={startOver}
                disabled={busy}
                style={styles.rowButton}
              />
            </View>

            <NoxText variant="caption" color={colors.textMuted} style={styles.help}>
              This code expires at {formatTime(step.challenge.otpExpiresAt)}. If it
              expires, request a new one; the activation ID stays the same until
              {" "}
              {formatTime(step.challenge.activationExpiresAt)}.
            </NoxText>
          </View>
        )}

        <NoxText variant="caption" color={colors.textMuted} style={styles.footer}>
          Activation is completed on the server. A code that is wrong, expired,
          already used, or revoked is rejected.
        </NoxText>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  screen: { flex: 1, backgroundColor: colors.background },
  content: {
    padding: spacing.xl,
    paddingTop: Platform.OS === "android" ? 24 : 48,
    paddingBottom: spacing.xxxl,
  },
  header: { gap: spacing.sm, marginBottom: spacing.xl, alignItems: "flex-start" },
  title: { marginTop: spacing.sm },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.xl,
    marginBottom: spacing.xl,
  },
  successCard: { borderColor: colors.success },
  cardTitle: { marginBottom: spacing.sm },
  paragraph: { marginBottom: spacing.lg },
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
    marginBottom: spacing.lg,
  },
  otpInput: {
    fontSize: 24,
    letterSpacing: 8,
    textAlign: "center",
  },
  banner: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
    backgroundColor: colors.surfaceElevated,
  },
  bannerNote: { marginTop: spacing.sm },
  help: { marginTop: spacing.md },
  rowButtons: {
    flexDirection: "row",
    gap: spacing.md,
    marginTop: spacing.lg,
  },
  rowButton: { flex: 1, minHeight: 44, paddingVertical: 8 },
  footer: { textAlign: "center" },
});

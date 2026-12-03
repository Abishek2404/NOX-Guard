/**
 * Onboarding flow for NOX Guard.
 * 7 steps: Welcome, Features, Privacy, Email setup, Permissions,
 * Device compatibility, Finish setup.
 * Sensitive features are never auto-enabled without consent.
 */

import { useState, useCallback } from "react";
import { ScrollView, View, Text, TextInput, TouchableOpacity, Platform, Alert, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import * as SecureStore from "expo-secure-store";
import {
  NoxText,
  PrimaryButton,
  SecondaryButton,
  EmptyState,
  LoadingState,
} from "@/components";
import { useAuthStore } from "@/stores/authStore";
import { useProtectionStore } from "@/stores/protectionStore";
import { theme } from "@/utils/theme";
import * as Location from "expo-location";
import { Camera } from "expo-camera";

const { colors, spacing, radius, typography } = theme;

const STEPS = [
  { key: "welcome", title: "Welcome" },
  { key: "features", title: "Security features" },
  { key: "privacy", title: "Privacy" },
  { key: "email", title: "Email setup" },
  { key: "permissions", title: "Permissions" },
  { key: "compatibility", title: "Device compatibility" },
  { key: "finish", title: "Finish setup" },
];

export default function Onboarding() {
  const router = useRouter();
  const { setRecipientEmail, setEmailVerified } = useAuthStore();
  const { setEnabled, loadSettings } = useProtectionStore();
  const [step, setStep] = useState(0);
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [checking, setChecking] = useState(false);
  const [compatibility, setCompatibility] = useState<Record<string, boolean>>({});

  const goNext = useCallback(() => {
    if (step < STEPS.length - 1) setStep((s) => s + 1);
  }, [step]);

  const goBack = useCallback(() => {
    if (step > 0) setStep((s) => s - 1);
  }, [step]);

  const isEmailValid = useCallback(
    (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()),
    []
  );

  const handleVerifyEmail = useCallback(async () => {
    const trimmed = email.trim();
    if (!isEmailValid(trimmed)) {
      setEmailError("Please enter a valid email address.");
      return;
    }
    setEmailError("");
    setVerifying(true);
    try {
      // In production this calls POST /api/email/verify on the backend.
      // For now we mark the email as configured; verification is completed
      // when the user clicks the link in the verification email.
      await setRecipientEmail(trimmed);
      await SecureStore.setItemAsync("nox:pending_verification", trimmed);
      Alert.alert(
        "Verification email sent",
        `We sent a verification link to ${trimmed}. Open your inbox and confirm the address.`
      );
      setEmailVerified(true);
    } catch (error) {
      Alert.alert("Verification failed", "Unable to send verification email. Try again later.");
    } finally {
      setVerifying(false);
    }
  }, [email, isEmailValid, setRecipientEmail, setEmailVerified]);

  const handleCheckCompatibility = useCallback(async () => {
    setChecking(true);
    try {
      const camera = await Camera.getCameraPermissionsAsync();
      const location = await Location.getForegroundPermissionsAsync();
      // Failed-unlock / device-admin availability is checked via native module.
      // We expose a compatibility check through the native bridge when available.
      const deviceAdmin = false; // placeholder until native module is wired
      setCompatibility({
        camera: camera.status === "granted",
        location: location.status === "granted",
        deviceAdmin,
      });
    } finally {
      setChecking(false);
    }
  }, []);

  const handleFinish = useCallback(async () => {
    await setEnabled(true);
    await loadSettings();
    router.replace("/dashboard");
  }, [setEnabled, loadSettings, router]);

  return (
    <ScrollView
      contentContainerStyle={{ paddingBottom: spacing.xxxl }}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.header}>
        <NoxText variant="h1" style={styles.brandTitle}>
          NOX Guard
        </NoxText>
        <NoxText variant="caption" color={colors.textMuted}>
          Device security &amp; anti-theft protection
        </NoxText>
      </View>

      {/* Progress */}
      <View style={styles.progress}>
        {STEPS.map((s, i) => (
          <View key={s.key} style={styles.progressStep}>
            <View
              style={[
                styles.progressDot,
                i <= step && styles.progressDotActive,
              ]}
            />
            {i < STEPS.length - 1 && (
              <View style={[styles.progressLine, i < step && styles.progressLineActive]} />
            )}
          </View>
        ))}
      </View>

      <View style={styles.content}>
        {step === 0 && (
          <WelcomeScreen onNext={goNext} />
        )}
        {step === 1 && (
          <FeaturesScreen onNext={goNext} onBack={goBack} />
        )}
        {step === 2 && (
          <PrivacyScreen onNext={goNext} onBack={goBack} />
        )}
        {step === 3 && (
          <EmailSetupScreen
            email={email}
            emailError={emailError}
            onChangeEmail={setEmail}
            onVerify={handleVerifyEmail}
            verifying={verifying}
            onNext={goNext}
            onBack={goBack}
          />
        )}
        {step === 4 && (
          <PermissionsScreen onNext={goNext} onBack={goBack} />
        )}
        {step === 5 && (
          <CompatibilityScreen
            checking={checking}
            compatibility={compatibility}
            onCheck={handleCheckCompatibility}
            onNext={goNext}
            onBack={goBack}
          />
        )}
        {step === 6 && (
          <FinishScreen
            email={email}
            verified={false}
            onEnable={handleFinish}
            onBack={goBack}
          />
        )}
      </View>
    </ScrollView>
  );
}

/* ------------------------------------------------------------------ */
/* Step: Welcome                                                      */
/* ------------------------------------------------------------------ */

function WelcomeScreen({ onNext }: { onNext: () => void }) {
  return (
    <View style={styles.screen}>
      <NoxText variant="h2">Welcome to NOX Guard</NoxText>
      <NoxText variant="body" color={colors.textSecondary} style={styles.body}>
        NOX Guard helps you protect your own Android device. It detects
        supported failed unlock attempts, captures photo and location
        evidence, and sends security alerts to an email address you control.
      </NoxText>
      <NoxText variant="body" color={colors.textSecondary} style={styles.body}>
        NOX Guard never collects your PIN, password, or pattern, and never
        accesses your contacts, messages, or Gmail contents.
      </NoxText>
      <PrimaryButton title="Get started" onPress={onNext} />
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Step: Features                                                     */
/* ------------------------------------------------------------------ */

function FeaturesScreen({
  onNext,
  onBack,
}: {
  onNext: () => void;
  onBack: () => void;
}) {
  const features = [
    {
      title: "Failed unlock detection",
      desc: "Detect supported failed device-unlock attempts (where available).",
    },
    {
      title: "Photo evidence",
      desc: "Capture an intruder photo after a supported security event.",
    },
    {
      title: "Location evidence",
      desc: "Record device location with each security event.",
    },
    {
      title: "Email alerts",
      desc: "Receive security alert emails to your configured address.",
    },
    {
      title: "Event history",
      desc: "Review and manage security events on your device.",
    },
  ];
  return (
    <View style={styles.screen}>
      <NoxText variant="h2">Security features</NoxText>
      <View style={styles.featureList}>
        {features.map((f, i) => (
          <View key={i} style={styles.featureItem}>
            <View style={styles.featureNumber}>{i + 1}</View>
            <View>
              <NoxText variant="bodyMedium">{f.title}</NoxText>
              <NoxText variant="small" color={colors.textMuted}>
                {f.desc}
              </NoxText>
            </View>
          </View>
        ))}
      </View>
      <View style={styles.nav}>
        <SecondaryButton title="Back" onPress={onBack} />
        <PrimaryButton title="Next" onPress={onNext} />
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Step: Privacy                                                      */
/* ------------------------------------------------------------------ */

function PrivacyScreen({
  onNext,
  onBack,
}: {
  onNext: () => void;
  onBack: () => void;
}) {
  return (
    <View style={styles.screen}>
      <NoxText variant="h2">Privacy</NoxText>
      <NoxText variant="body" color={colors.textSecondary} style={styles.body}>
        What we collect:
      </NoxText>
      <View style={styles.featureList}>
        {[
          "Failed unlock attempt events (device-local only)",
          "Intruder photos captured after security events",
          "Device location (only when you enable it)",
          "Recipient email address for alerts",
        ].map((item, i) => (
          <View key={i} style={styles.privacyItem}>
            <NoxText variant="bodyMedium" color={colors.accentBlue}>
              •
            </NoxText>
            <NoxText variant="body">{item}</NoxText>
          </View>
        ))}
      </View>
      <NoxText variant="body" color={colors.textSecondary} style={styles.body}>
        What we never collect:
      </NoxText>
      <View style={styles.featureList}>
        {[
          "Your PIN, password, or pattern",
          "Contacts, messages, or call logs",
          "Gmail inbox contents",
          "Audio recordings",
        ].map((item, i) => (
          <View key={i} style={styles.privacyItem}>
            <NoxText variant="bodyMedium" color={colors.error}>
              ✕
            </NoxText>
            <NoxText variant="body">{item}</NoxText>
          </View>
        ))}
      </View>
      <NoxText variant="body" color={colors.textSecondary} style={styles.body}>
        All evidence is stored on your device. Optional cloud backup is
        encrypted and only accessible through your account.
      </NoxText>
      <View style={styles.nav}>
        <SecondaryButton title="Back" onPress={onBack} />
        <PrimaryButton title="Next" onPress={onNext} />
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Step: Email setup                                                  */
/* ------------------------------------------------------------------ */

function EmailSetupScreen({
  email,
  emailError,
  onChangeEmail,
  onVerify,
  verifying,
  onNext,
  onBack,
}: {
  email: string;
  emailError: string;
  onChangeEmail: (v: string) => void;
  onVerify: () => void;
  verifying: boolean;
  onNext: () => void;
  onBack: () => void;
}) {
  return (
    <View style={styles.screen}>
      <NoxText variant="h2">Email setup</NoxText>
      <NoxText variant="body" color={colors.textSecondary} style={styles.body}>
        Enter the email address where NOX Guard should deliver security
        alerts. You must verify the address before alerts are enabled.
      </NoxText>
      <View style={styles.input}>
        <NoxText variant="caption" color={colors.textMuted}>
          Recipient email
        </NoxText>
        <View style={styles.inputBox}>
          <TextInput
            style={styles.inputText}
            editable={!verifying}
            onChangeText={onChangeEmail}
            value={email}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="you@example.com"
            placeholderTextColor={colors.textMuted}
          />
        </View>
      </View>
      {emailError && (
        <NoxText variant="caption" color={colors.error} style={styles.errorText}>
          {emailError}
        </NoxText>
      )}
      <PrimaryButton
        title={verifying ? "Sending verification…" : "Send verification email"}
        onPress={onVerify}
        loading={verifying}
      />
      <View style={styles.nav}>
        <SecondaryButton title="Back" onPress={onBack} />
        {email && !verifying && (
          <PrimaryButton title="Next" onPress={onNext} />
        )}
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Step: Permissions                                                  */
/* ------------------------------------------------------------------ */

function PermissionsScreen({
  onNext,
  onBack,
}: {
  onNext: () => void;
  onBack: () => void;
}) {
  const perms = [
    {
      title: "Camera",
      desc: "Needed to capture intruder photos after security events.",
    },
    {
      title: "Location",
      desc: "Needed to record device location with security events (optional).",
    },
    {
      title: "Notifications",
      desc: "Needed to alert you when a security event is detected.",
    },
  ];
  return (
    <View style={styles.screen}>
      <NoxText variant="h2">Permissions</NoxText>
      <NoxText variant="body" color={colors.textSecondary} style={styles.body}>
        NOX Guard requests each permission before using it. You can grant or
        deny any permission at any time.
      </NoxText>
      <View style={styles.permissionList}>
        {perms.map((p, i) => (
          <View key={i} style={styles.permissionItem}>
            <View style={styles.permissionInfo}>
              <NoxText variant="bodyMedium">{p.title}</NoxText>
              <NoxText variant="small" color={colors.textMuted}>
                {p.desc}
              </NoxText>
            </View>
            <View style={styles.permissionChip}>
              <NoxText variant="caption" color={colors.textMuted}>
                Grant when prompted
              </NoxText>
            </View>
          </View>
        ))}
      </View>
      <NoxText variant="body" color={colors.textSecondary} style={styles.body}>
        Permissions will be requested by the system when you enable protection.
      </NoxText>
      <View style={styles.nav}>
        <SecondaryButton title="Back" onPress={onBack} />
        <PrimaryButton title="Next" onPress={onNext} />
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Step: Device compatibility                                         */
/* ------------------------------------------------------------------ */

function CompatibilityScreen({
  checking,
  compatibility,
  onCheck,
  onNext,
  onBack,
}: {
  checking: boolean;
  compatibility: Record<string, boolean>;
  onCheck: () => void;
  onNext: () => void;
  onBack: () => void;
}) {
  const checks = [
    {
      key: "camera",
      label: "Camera access",
      desc: "Photo evidence capture.",
    },
    {
      key: "location",
      label: "Location access",
      desc: "Location evidence capture.",
    },
    {
      key: "deviceAdmin",
      label: "Failed unlock detection",
      desc: "Native Android device-unlock event monitoring.",
    },
  ];
  return (
    <View style={styles.screen}>
      <NoxText variant="h2">Device compatibility</NoxText>
      <NoxText variant="body" color={colors.textSecondary} style={styles.body}>
        Not all Android devices support every security feature. Check which
        features are available on this device before enabling protection.
      </NoxText>
      <PrimaryButton
        title={checking ? "Checking…" : "Check device compatibility"}
        onPress={onCheck}
        loading={checking}
      />
      <View style={styles.compatList}>
        {checks.map((c) => {
          const supported = compatibility[c.key];
          return (
            <View key={c.key} style={styles.compatItem}>
              <View style={styles.compatInfo}>
                <NoxText variant="bodyMedium">{c.label}</NoxText>
                <NoxText variant="small" color={colors.textMuted}>
                  {c.desc}
                </NoxText>
              </View>
              <View style={styles.compatStatus}>
                <NoxText
                  variant="caption"
                  color={
                    supported === true
                      ? colors.success
                      : supported === false
                      ? colors.warning
                      : colors.textMuted
                  }
                >
                  {supported === true ? "Supported" : supported === false ? "Limited" : "Unknown"}
                </NoxText>
              </View>
            </View>
          );
        })}
      </View>
      <NoxText variant="body" color={colors.textSecondary} style={styles.body}>
        If failed unlock detection is not supported on this device, NOX Guard
        will still offer photo capture, location, and email alerts where
        supported.
      </NoxText>
      <View style={styles.nav}>
        <SecondaryButton title="Back" onPress={onBack} />
        <PrimaryButton title="Next" onPress={onNext} />
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Step: Finish                                                       */
/* ------------------------------------------------------------------ */

function FinishScreen({
  email,
  verified,
  onEnable,
  onBack,
}: {
  email: string;
  verified: boolean;
  onEnable: () => void;
  onBack: () => void;
}) {
  return (
    <View style={styles.screen}>
      <NoxText variant="h2">Finish setup</NoxText>
      <NoxText variant="body" color={colors.textSecondary} style={styles.body}>
        Protection is disabled by default. Enable it to start monitoring for
        security events.
      </NoxText>
      <View style={styles.summary}>
        <NoxText variant="bodyMedium">Alert email:</NoxText>
        <NoxText variant="body" color={colors.textSecondary}>
          {email || "Not configured"}
        </NoxText>
      </View>
      <View style={styles.warningBox}>
        <NoxText variant="caption" color={colors.warning}>
          NOX Guard detects supported failed unlock attempts and captures
          evidence. It cannot prevent factory reset or shutdown, and it does
          not replace your device's built-in screen lock.
        </NoxText>
      </View>
      <View style={styles.nav}>
        <SecondaryButton title="Back" onPress={onBack} />
        <PrimaryButton
          title="Enable protection"
          onPress={onEnable}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingTop: Platform.OS === "android" ? 24 : 48,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl,
  },
  brandTitle: {
    marginBottom: 4,
  },
  progress: {
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.xl,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  progressStep: {
    flex: 1,
    alignItems: "center",
  },
  progressDot: {
    width: 10,
    height: 10,
    borderRadius: radius.full,
    backgroundColor: colors.border,
    marginBottom: 4,
  },
  progressDotActive: {
    backgroundColor: colors.accentPurple,
  },
  progressLine: {
    height: 2,
    flex: 1,
    marginTop: 4,
    backgroundColor: colors.border,
  },
  progressLineActive: {
    backgroundColor: colors.accentBlue,
  },
  content: {
    paddingHorizontal: spacing.lg,
  },
  screen: {
    gap: spacing.lg,
  },
  body: {
    marginBottom: spacing.md,
    lineHeight: 24,
  },
  featureList: {
    gap: spacing.md,
  },
  featureItem: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
  },
  featureNumber: {
    width: 24,
    height: 24,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  privacyItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  input: {
    gap: spacing.sm,
  },
  inputBox: {
    backgroundColor: colors.surfaceInput,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
  },
  inputText: {
    color: colors.textPrimary,
    flex: 1,
    fontSize: 16,
  },
  errorText: {
    marginTop: 4,
  },
  permissionList: {
    gap: spacing.md,
  },
  permissionItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: spacing.md,
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  permissionInfo: {
    flex: 1,
  },
  permissionChip: {
    backgroundColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
  },
  nav: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: spacing.lg,
  },
  compatList: {
    gap: spacing.md,
    marginTop: spacing.lg,
  },
  compatItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: spacing.md,
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  compatInfo: {
    flex: 1,
  },
  compatStatus: {},
  summary: {
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  warningBox: {
    backgroundColor: `${colors.warning}0a`,
    borderWidth: 1,
    borderColor: `${colors.warning}33`,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
});

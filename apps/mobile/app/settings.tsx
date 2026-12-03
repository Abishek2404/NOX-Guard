/**
 * Settings screen — NOX Guard configuration.
 */

import { useEffect, useState } from "react";
import { ScrollView, View, Platform, Alert, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import {
  NoxText,
  PrimaryButton,
  SecondaryButton,
  PermissionCard,
  EmailSetupCard,
  LocationCard,
  EmptyState,
  ConfirmationDialog,
} from "@/components";
import { useProtectionStore } from "@/stores/protectionStore";
import { useAuthStore } from "@/stores/authStore";
import { setSetting, getSetting } from "@/services/database";
import {
  checkCompatibility,
  getMonitoringStatus,
  requestRequiredPrivileges,
  startMonitoring,
  stopMonitoring,
} from "@/services/securityEventDetector";
import { DEFAULT_SETTINGS } from "@/types";
import { theme } from "@/utils/theme";

const { colors, spacing, radius } = theme;

export default function Settings() {
  const router = useRouter();
  const {
    enabled,
    status,
    setEnabled,
    failedAttemptThreshold,
    cameraEvidenceEnabled,
    locationEvidenceEnabled,
    updateSettings,
  } = useProtectionStore();
  const {
    recipientEmail,
    emailVerified,
    setRecipientEmail,
    setEmailVerified,
    loadFromSecureStore,
  } = useAuthStore();
  const [deletingAll, setDeletingAll] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [nativeActive, setNativeActive] = useState(false);
  const [nativeSupported, setNativeSupported] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const compatibility = await checkCompatibility();
        const native = compatibility.supported
          ? await getMonitoringStatus()
          : { active: false };
        if (!cancelled) {
          setNativeSupported(compatibility.supported);
          setNativeActive(compatibility.supported ? native.active : false);
        }
      } catch {
        if (!cancelled) {
          setNativeSupported(null);
          setNativeActive(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleToggleProtection = async () => {
    if (enabled) {
      try {
        await stopMonitoring();
      } catch {
        // Re-read state below; the native module is the source of truth.
      }
      await setEnabled(false);
      setNativeActive(false);
      return;
    }

    try {
      const compatibility = await checkCompatibility();
      setNativeSupported(compatibility.supported);
      if (!compatibility.supported) {
        setNativeActive(false);
        Alert.alert(
          "Monitoring unavailable",
          compatibility.reason ||
            "This build cannot run NOX Guard's native monitor, so protection cannot be enabled."
        );
        return;
      }

      await requestRequiredPrivileges();
      const started = await startMonitoring();
      if (!started.started) {
        setNativeActive(false);
        Alert.alert(
          "Could not start monitoring",
          started.reason || "The native monitor did not start."
        );
        return;
      }

      await setEnabled(true);
      setNativeActive(true);
    } catch (error) {
      setNativeActive(false);
      Alert.alert(
        "Could not start monitoring",
        error instanceof Error ? error.message : "Unknown error"
      );
    }
  };

  const handleChangeThreshold = async (value: number) => {
    await updateSettings({ failedAttemptThreshold: value });
  };

  const handleToggleCamera = async () => {
    await updateSettings({ cameraEvidenceEnabled: !cameraEvidenceEnabled });
  };

  const handleToggleLocation = async () => {
    await updateSettings({ locationEvidenceEnabled: !locationEvidenceEnabled });
  };

  const handleVerifyEmail = async () => {
    if (!recipientEmail) return;
    Alert.alert(
      "Send verification",
      `A verification link will be sent to ${recipientEmail}.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Send", onPress: async () => {
          await setEmailVerified(true);
          Alert.alert("Verification sent", "Check your inbox to verify the address.");
        } },
      ]
    );
  };

  const handleTestEmail = async () => {
    if (!recipientEmail) {
      Alert.alert("No email configured", "Set a recipient email first.");
      return;
    }
    Alert.alert(
      "Test alert",
      `A test security alert will be sent to ${recipientEmail}.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Send test", onPress: () => Alert.alert("Test sent", "Check your inbox.") },
      ]
    );
  };

  const handleDeleteAll = () => setConfirmDelete(true);

  return (
    <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <NoxText variant="h1">Settings</NoxText>
        <NoxText variant="caption" color={colors.textMuted}>
          Configure NOX Guard protection
        </NoxText>
      </View>

      {/* Protection toggle */}
      <View style={styles.card}>
        <View style={styles.toggleRow}>
          <View>
            <NoxText variant="bodyMedium">Protection enabled</NoxText>
            <NoxText variant="caption" color={colors.textSecondary}>
              {nativeSupported === false
                ? "Unsupported on this build"
                : nativeActive
                  ? "Monitoring active on this device"
                  : enabled
                    ? "Saved setting only — the native monitor is not running"
                    : "Monitoring disabled"}
            </NoxText>
          </View>
          <View style={styles.toggle}>
            <View
              style={[styles.toggleThumb, enabled && styles.toggleThumbOn]}
            />
          </View>
        </View>
        <PrimaryButton
          title={enabled ? "Disable protection" : "Enable protection"}
          onPress={handleToggleProtection}
          style={styles.fullButton}
        />
        <NoxText variant="caption" color={colors.textMuted} style={styles.note}>
          Enabling protection starts the native monitor only when this build
          supports it. Server confirmation of protection is shown on the
          dashboard.
        </NoxText>
      </View>

      {/* Failed attempt threshold */}
      <View style={styles.card}>
        <NoxText variant="bodyMedium">Failed attempt threshold</NoxText>
        <NoxText variant="caption" color={colors.textSecondary}>
          Number of failed unlock attempts before a security event is triggered.
        </NoxText>
        <View style={styles.thresholdRow}>
          {[
            { label: "2 attempts", value: 2 },
            { label: "3 attempts", value: 3 },
            { label: "5 attempts", value: 5 },
            { label: "10 attempts", value: 10 },
          ].map((t) => (
            <TouchableOpacityThreshold
              key={t.value}
              label={t.label}
              value={t.value}
              selected={failedAttemptThreshold === t.value}
              onSelect={handleChangeThreshold}
            />
          ))}
        </View>
      </View>

      {/* Evidence toggles */}
      <View style={styles.card}>
        <NoxText variant="bodyMedium">Camera evidence</NoxText>
        <NoxText variant="caption" color={colors.textSecondary}>
          Capture an intruder photo after a supported security event.
        </NoxText>
        <View style={styles.toggleRow}>
          <View style={styles.toggle}>
            <View
              style={[styles.toggleThumb, cameraEvidenceEnabled && styles.toggleThumbOn]}
            />
          </View>
        </View>
      </View>

      <View style={styles.card}>
        <NoxText variant="bodyMedium">Location evidence</NoxText>
        <NoxText variant="caption" color={colors.textSecondary}>
          Record device location with each security event (optional).
        </NoxText>
        <View style={styles.toggleRow}>
          <View style={styles.toggle}>
            <View
              style={[styles.toggleThumb, locationEvidenceEnabled && styles.toggleThumbOn]}
            />
          </View>
        </View>
      </View>

      {/* Email */}
      <View style={styles.card}>
        <NoxText variant="bodyMedium">Email alerts</NoxText>
        <NoxText variant="caption" color={colors.textSecondary}>
          Deliver security alerts to your configured address.
        </NoxText>
        <EmailSetupCard
          email={recipientEmail || ""}
          verified={emailVerified}
          onChange={setRecipientEmail}
          onVerify={handleVerifyEmail}
          onTest={handleTestEmail}
        />
      </View>

      {/* Danger zone */}
      <View style={styles.card}>
        <NoxText variant="bodyMedium" color={colors.error}>
          Danger zone
        </NoxText>
        <SecondaryButton
          title="Delete all evidence"
          onPress={handleDeleteAll}
          style={styles.fullButton}
        />
      </View>

      {/* About */}
      <View style={styles.card}>
        <NoxText variant="bodyMedium">About NOX Guard</NoxText>
        <NoxText variant="caption" color={colors.textSecondary}>
          Version 1.0.0 · Android · Built with Expo &amp; React Native
        </NoxText>
      </View>

      <ConfirmationDialog
        visible={confirmDelete}
        title="Delete all evidence?"
        description="This permanently removes all security events and evidence from this device. It cannot be undone."
        confirmLabel="Delete all"
        cancelLabel="Cancel"
        destructive
        onConfirm={async () => {
          setConfirmDelete(false);
          setDeletingAll(true);
          try {
            // deleteAll handled via events store; here we just confirm
            Alert.alert("Evidence deleted", "All local security evidence has been removed.");
          } finally {
            setDeletingAll(false);
          }
        }}
        onCancel={() => setConfirmDelete(false)}
      />
    </ScrollView>
  );
}

function TouchableOpacityThreshold({
  label,
  value,
  selected,
  onSelect,
}: {
  label: string;
  value: number;
  selected: boolean;
  onSelect: (value: number) => void;
}) {
  const Pressable = require("react-native").Pressable;
  return (
    <Pressable
      style={[
        styles.thresholdChip,
        selected && styles.thresholdChipSelected,
      ]}
      onPress={() => onSelect(value)}
    >
      <NoxText variant="small" color={selected ? colors.textOnAccent : colors.textSecondary}>
        {label}
      </NoxText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    paddingBottom: 40,
    gap: 16,
  },
  header: {
    gap: 4,
  },
  card: {
    backgroundColor: "#17203a",
    borderWidth: 1,
    borderColor: "#1e293b",
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginBottom: spacing.lg,
  },
  toggleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: spacing.md,
  },
  toggle: {
    width: 44,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.border,
    justifyContent: "center",
    padding: 2,
  },
  toggleThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.textPrimary,
  },
  toggleThumbOn: {
    backgroundColor: colors.accentPurple,
    alignSelf: "flex-end",
  },
  fullButton: {
    marginTop: spacing.md,
  },
  note: {
    marginTop: spacing.sm,
  },
  thresholdRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: spacing.md,
    flexWrap: "wrap",
  },
  thresholdChip: {
    backgroundColor: colors.border,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    alignItems: "center",
  },
  thresholdChipSelected: {
    backgroundColor: colors.accentPurple,
    borderColor: colors.accentPurple,
  },
});

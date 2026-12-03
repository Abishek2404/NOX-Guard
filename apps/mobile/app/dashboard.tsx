/**
 * Dashboard — protection status for this handset.
 *
 * The screen is deliberately conservative:
 *   - "Monitoring" is only shown as running when the native module says so.
 *   - The "confirmed" badge requires a recent backend report for the linked
 *     device as well.
 *   - Native unavailability is shown as unsupported, never as active.
 *   - Nothing here claims remote capture or remote protection.
 */

import { useCallback, useEffect, useState } from "react";
import { Alert, Platform, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import {
  EmptyState,
  EventCard,
  LoadingState,
  NoxText,
  PrimaryButton,
  SecondaryButton,
  SecurityStatusCard,
} from "@/components";
import { useProtectionStore } from "@/stores/protectionStore";
import { useEventsStore } from "@/stores/eventsStore";
import { useSessionStore } from "@/stores/sessionStore";
import {
  checkCompatibility,
  getMonitoringStatus,
  requestRequiredPrivileges,
  startMonitoring,
  stopMonitoring,
} from "@/services/securityEventDetector";
import { customerApi } from "@/services/customerApi";
import { isReportFresh } from "@/utils/customerStatus";
import type { CustomerDeviceView } from "@nox-guard/shared";
import { theme } from "@/utils/theme";

const { colors, spacing, radius } = theme;

export default function Dashboard() {
  const router = useRouter();
  const { token, user } = useSessionStore();
  const {
    enabled,
    status,
    monitoringActive,
    setEnabled,
    setStatus,
    setMonitoringActive,
    loadSettings,
  } = useProtectionStore();
  const {
    events,
    total,
    loading,
    fetchEvents,
    selectEvent,
  } = useEventsStore();

  const [nativeSupported, setNativeSupported] = useState<boolean | null>(null);
  const [nativeReason, setNativeReason] = useState<string | null>(null);
  const [backendDevice, setBackendDevice] = useState<CustomerDeviceView | null>(
    null
  );

  const fetchBackendDevice = useCallback(async () => {
    if (!token || user?.role !== "CUSTOMER") return null;
    try {
      const { overview } = await customerApi.overview(token);
      const device = overview.devices[0] ?? null;
      setBackendDevice(device);
      return device;
    } catch {
      // Offline or unavailable: keep the local, honest state.
      return null;
    }
  }, [token, user?.role]);

  const syncProtection = useCallback(
    async (active: boolean) => {
      if (!token || user?.role !== "CUSTOMER") return;
      try {
        const device = backendDevice ?? (await fetchBackendDevice());
        if (!device) return;
        const result = await customerApi.reportProtection(token, device.deviceId, {
          active,
        });
        setBackendDevice(result.device);
      } catch {
        // A failed sync must not change what the native module reported.
      }
    },
    [token, user?.role, backendDevice, fetchBackendDevice]
  );

  /** Read the real native state and never infer it from a stored flag. */
  const refreshNativeState = useCallback(async () => {
    try {
      const compatibility = await checkCompatibility();
      setNativeSupported(compatibility.supported);
      setNativeReason(compatibility.reason ?? null);

      if (!compatibility.supported) {
        setMonitoringActive(false);
        setStatus("unsupported");
        return;
      }

      const native = await getMonitoringStatus();
      setMonitoringActive(native.active);
      if (native.active) {
        await setEnabled(true);
        setStatus("enabled");
      } else {
        await setEnabled(false);
        setStatus("disabled");
      }
    } catch {
      setNativeSupported(null);
      setNativeReason("NOX Guard could not read the native monitoring state.");
      setMonitoringActive(false);
      setStatus("error");
    }
  }, [setEnabled, setMonitoringActive, setStatus]);

  useEffect(() => {
    (async () => {
      await loadSettings();
      await refreshNativeState();
    })();
    fetchEvents();
    void fetchBackendDevice();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleToggleProtection = async () => {
    if (monitoringActive) {
      Alert.alert(
        "Stop monitoring?",
        "This stops the native monitor on this handset. NOX Guard will not report protection as active.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Stop",
            style: "destructive",
            onPress: async () => {
              try {
                await stopMonitoring();
              } catch {
                // The state below is re-read from the native module.
              }
              await setEnabled(false);
              setMonitoringActive(false);
              setStatus("disabled");
              await refreshNativeState();
              await syncProtection(false);
            },
          },
        ]
      );
      return;
    }

    try {
      const privileges = await requestRequiredPrivileges();
      const compatibility = await checkCompatibility();
      setNativeSupported(compatibility.supported);
      setNativeReason(compatibility.reason ?? null);

      if (!compatibility.supported) {
        setStatus("unsupported");
        Alert.alert(
          "Monitoring unavailable",
          compatibility.reason ||
            privileges.message ||
            "This build cannot run native monitoring."
        );
        return;
      }

      const started = await startMonitoring();
      if (!started.started) {
        setStatus("error");
        Alert.alert(
          "Could not start monitoring",
          started.reason || "The native monitor did not start."
        );
        return;
      }

      await setEnabled(true);
      setStatus("enabled");
      setMonitoringActive(true);
      await syncProtection(true);
    } catch (error) {
      setStatus("error");
      Alert.alert(
        "Could not start monitoring",
        error instanceof Error ? error.message : "Unknown error"
      );
    }
  };

  const backendConfirmed =
    backendDevice?.protectionReportedEnabled === true &&
    isReportFresh(backendDevice.protectionReportedAt);
  const nativeActive = monitoringActive && nativeSupported === true;

  const cardStatus = (() => {
    if (nativeSupported === false) return "unsupported" as const;
    if (nativeActive && backendConfirmed) return "protected" as const;
    if (nativeActive) return "pending" as const;
    return "disabled" as const;
  })();

  const cardTitle = (() => {
    if (nativeSupported === false) return "Monitoring unavailable";
    if (nativeActive) return "Monitoring active on this device";
    return "Protection is off";
  })();

  const cardSubtitle = (() => {
    if (nativeSupported === false) {
      return (
        nativeReason ||
        "The native monitor is not available in this build, so protection is not active."
      );
    }
    if (nativeActive && backendConfirmed) {
      return "The native monitor is active and NOX Guard has a recent report from this device.";
    }
    if (nativeActive) {
      return "The native monitor is active on this handset, but server confirmation is pending.";
    }
    return "No native monitoring is running. Enable protection to start monitoring.";
  })();

  return (
    <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <NoxText variant="h1">NOX Guard</NoxText>
        <NoxText variant="caption" color={colors.textMuted}>
          Device security dashboard · {Platform.OS}
        </NoxText>
      </View>

      <SecurityStatusCard
        status={cardStatus}
        title={cardTitle}
        subtitle={cardSubtitle}
        onPress={() => router.push("/settings")}
      />

      <View style={styles.controlRow}>
        <PrimaryButton
          title={monitoringActive ? "Stop protection" : "Start protection"}
          onPress={handleToggleProtection}
          style={styles.flexButton}
        />
        <SecondaryButton
          title="Settings"
          onPress={() => router.push("/settings")}
          style={styles.flexButton}
        />
      </View>

      <View style={styles.infoCard}>
        <NoxText variant="bodyMedium">Monitoring status</NoxText>
        <NoxText variant="small" color={colors.textSecondary}>
          {nativeSupported === false
            ? "Unsupported — the native monitor is not available in this build."
            : nativeActive
              ? "Active — the native module reports monitoring on this handset."
              : "Inactive — no native monitor is running."}
        </NoxText>
        <NoxText variant="small" color={colors.textMuted} style={styles.note}>
          Failed unlock detection depends on Android device-admin support and is
          not available on all devices. Local protection is stored as {String(enabled)}.
        </NoxText>
      </View>

      <View style={styles.infoCard}>
        <NoxText variant="bodyMedium">Server confirmation</NoxText>
        <NoxText variant="small" color={colors.textSecondary}>
          {user?.role !== "CUSTOMER"
            ? "Server-side protection reporting applies to linked customer devices."
            : !backendDevice
              ? "No linked device found. Activate a device to report protection state."
              : backendDevice.protectionReportedEnabled
                ? backendConfirmed
                  ? "Reported as enabled recently."
                  : "The last enabled report is stale."
                : "No enabled protection report has been received."}
        </NoxText>
        {backendDevice ? (
          <NoxText variant="caption" color={colors.textMuted} style={styles.note}>
            Device {backendDevice.deviceId} · status {status}
          </NoxText>
        ) : null}
      </View>

      <View style={styles.sectionHeader}>
        <NoxText variant="h2">Recent events</NoxText>
        <SecondaryButton title="View all" onPress={() => router.push("/events")} />
      </View>

      {loading ? (
        <LoadingState message="Loading events…" />
      ) : events.length === 0 ? (
        <EmptyState
          title="No security events"
          description="Events will appear here when protection detects a supported security event."
          icon={<View style={styles.emptyIcon} />}
        />
      ) : (
        <View style={styles.eventList}>
          {events.slice(0, 5).map((event) => (
            <EventCard key={event.id} event={event} onPress={() => selectEvent(event)} />
          ))}
        </View>
      )}

      <View style={styles.footer}>
        <SecondaryButton title="Account" onPress={() => router.replace("/")} />
        <NoxText variant="caption" color={colors.textMuted} style={styles.footerText}>
          NOX Guard v1.0.0 · {Platform.OS} · {total} stored event
          {total === 1 ? "" : "s"}
        </NoxText>
      </View>
    </ScrollView>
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
  controlRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 8,
  },
  flexButton: {
    flex: 1,
  },
  infoCard: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginTop: spacing.sm,
  },
  note: {
    marginTop: 6,
  },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 16,
  },
  eventList: {
    gap: 10,
  },
  emptyIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.surfaceInput,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  footer: {
    marginTop: 24,
    alignItems: "center",
    gap: 12,
  },
  footerText: {
    textAlign: "center",
  },
});

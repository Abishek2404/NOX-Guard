/**
 * Event details screen — view a single security event, its evidence,
 * location, and email delivery status.
 */

import { useEffect, useState } from "react";
import { View, Platform, Alert, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import {
  NoxText,
  PrimaryButton,
  SecondaryButton,
  EvidencePreview,
  EmptyState,
  LoadingState,
  ErrorState,
} from "@/components";
import { useProtectionStore } from "@/stores/protectionStore";
import { useEventsStore } from "@/stores/eventsStore";
import { useLocationCapture } from "@/hooks/useLocationCapture";
import { theme } from "@/utils/theme";
import type { SecurityEvent } from "@/types";

const { colors, spacing, radius } = theme;

export default function EventDetails() {
  const router = useRouter();
  const { events, selectEvent, retryEmail } = useEventsStore();
  const { captureLocation } = useLocationCapture();
  const [event, setEvent] = useState<SecurityEvent | null>(null);
  const [loading, setLoading] = useState(true);

  const eventId = (router as any).getCurrentRoute()?.params?.id;

  useEffect(() => {
    if (!eventId) {
      setLoading(false);
      return;
    }
    const ev = events.find((e) => e.id === eventId);
    if (ev) {
      setEvent(ev);
      selectEvent(ev);
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, eventId, selectEvent]);

  const handleRetryEmail = async () => {
    if (!event) return;
    try {
      await retryEmail(event.id);
      setEvent((prev) => (prev ? { ...prev, emailSent: true } : prev));
      Alert.alert("Email retried", "A retry was requested for this event.");
    } catch {
      Alert.alert("Retry failed", "Unable to retry email delivery.");
    }
  };

  const handleViewLocation = async () => {
    if (!event?.location) {
      // Capture fresh location
      const loc = await captureLocation();
      if (loc) Alert.alert("Location captured", `${loc.latitude.toFixed(6)}, ${loc.longitude.toFixed(6)}`);
      return;
    }
    Alert.alert(
      "Event location",
      `${event.location.latitude.toFixed(6)}, ${event.location.longitude.toFixed(6)}\nAccuracy: ±${Math.round(event.location.accuracy)} m`
    );
  };

  if (loading) return <LoadingState message="Loading event…" />;
  if (!event) return <ErrorState title="Event not found" description="The requested security event could not be loaded." />;

  return (
    <View style={styles.container}>
      <NoxText variant="h1">Event details</NoxText>
      <NoxText variant="caption" color={colors.textMuted}>
        {new Date(event.timestamp).toLocaleString()}
      </NoxText>

      <View style={styles.eventTypeBadge}>
        <NoxText variant="caption" color={colors.accentBlue}>
          {event.type.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}
        </NoxText>
      </View>

      {/* Photo evidence */}
      <View style={styles.section}>
        <NoxText variant="bodyMedium">Photo evidence</NoxText>
        {event.photoCaptured && event.photoPath ? (
          <EvidencePreview uri={event.photoPath} onDelete={() => Alert.alert("Delete", "Evidence deletion handled in settings.")} />
        ) : (
          <EmptyState
            title="No photo"
            description="No photo evidence was captured for this event."
            icon={<View style={styles.emptyIcon} />}
          />
        )}
      </View>

      {/* Location */}
      <View style={styles.section}>
        <NoxText variant="bodyMedium">Location</NoxText>
        {event.location ? (
          <View style={styles.locationRow}>
            <NoxText variant="body">
              {event.location.latitude.toFixed(6)}, {event.location.longitude.toFixed(6)}
            </NoxText>
            <SecondaryButton title="Open in map" onPress={handleViewLocation} />
          </View>
        ) : (
          <SecondaryButton title="Capture location" onPress={handleViewLocation} />
        )}
        <NoxText variant="caption" color={colors.textMuted} style={styles.locationNote}>
          {event.location
            ? `Accuracy: ±${Math.round(event.location.accuracy)} m`
            : "Location evidence not captured for this event."}
        </NoxText>
      </View>

      {/* Status */}
      <View style={styles.section}>
        <NoxText variant="bodyMedium">Delivery status</NoxText>
        <View style={styles.statusRow}>
          <View style={styles.statusItem}>
            <NoxText variant="caption" color={colors.textMuted}>
              Email
            </NoxText>
            <NoxText variant="bodyMedium" color={event.emailSent ? colors.success : colors.error}>
              {event.emailSent ? "Sent" : "Not sent"}
            </NoxText>
          </View>
          <View style={styles.statusItem}>
            <NoxText variant="caption" color={colors.textMuted}>
              Backup
            </NoxText>
            <NoxText variant="bodyMedium" color={colors.textMuted}>
              {event.backedUp ? "Backed up" : "Local only"}
            </NoxText>
          </View>
        </View>
      </View>

      <View style={styles.actions}>
        {!event.emailSent && (
          <PrimaryButton title="Retry email" onPress={handleRetryEmail} style={styles.flexButton} />
        )}
        <SecondaryButton
          title="Delete event"
          onPress={() => Alert.alert("Coming soon", "Delete this event from the event list screen.")}
          style={styles.flexButton}
        />
      </View>

      <View style={styles.footer}>
        <NoxText variant="caption" color={colors.textMuted}>
          Event ID: {event.id}
        </NoxText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    gap: 16,
  },
  eventTypeBadge: {
    alignSelf: "flex-start",
    backgroundColor: "#17203a",
    borderWidth: 1,
    borderColor: "#1e293b",
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginBottom: 12,
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
  },
  section: {
    gap: 10,
  },
  emptyIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#1e293b",
    borderWidth: 1,
    borderColor: "#1e293b",
    alignItems: "center",
    justifyContent: "center",
  },
  locationRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  locationNote: {
    marginTop: 4,
  },
  statusRow: {
    flexDirection: "row",
    gap: 12,
  },
  statusItem: {
    flex: 1,
    gap: 4,
  },
  actions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 12,
  },
  flexButton: {
    flex: 1,
  },
  footer: {
    marginTop: 20,
  },
});

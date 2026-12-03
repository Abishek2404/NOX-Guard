/**
 * Event history screen — list of security events with filtering.
 */

import { useEffect, useState } from "react";
import { ScrollView, View, Platform, Alert, TouchableOpacity, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import {
  NoxText,
  PrimaryButton,
  SecondaryButton,
  EventCard,
  EmptyState,
  LoadingState,
  ErrorState,
  ConfirmationDialog,
} from "@/components";
import { useEventsStore } from "@/stores/eventsStore";
import { theme } from "@/utils/theme";
import type { SecurityEventType } from "@/types";

const { colors, spacing, radius } = theme;

const FILTERS: { value: SecurityEventType | null; label: string }[] = [
  { value: null, label: "All events" },
  { value: "failed_unlock", label: "Failed unlock" },
  { value: "intruder_photo", label: "Photo evidence" },
  { value: "location_captured", label: "Location" },
  { value: "alarm_triggered", label: "Alarm" },
  { value: "video_captured", label: "Video" },
];

export default function Events() {
  const router = useRouter();
  const {
    events,
    total,
    loading,
    fetchEvents,
    selectedEvent,
    selectEvent,
    setFilterType,
    deleteEvent,
    deleteAll,
    filterType,
  } = useEventsStore();
  const [filterIndex, setFilterIndex] = useState(0);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);

  useEffect(() => {
    fetchEvents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleFilter = (value: SecurityEventType | null) => {
    setFilterIndex(FILTERS.findIndex((f) => f.value === value));
    setFilterType(value);
  };

  const handleDeleteAll = async () => {
    setDeletingAll(true);
    try {
      await deleteAll();
    } finally {
      setDeletingAll(false);
      setConfirmDeleteAll(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <NoxText variant="h1">Event history</NoxText>
        <NoxText variant="caption" color={colors.textMuted}>
          {total} security event{total !== 1 ? "s" : ""} recorded
        </NoxText>
      </View>

      {/* Filters */}
      <View style={styles.filterRow}>
        {FILTERS.map((f, i) => (
          <TouchableOpacity
            key={f.value}
            style={[
              styles.filterChip,
              filterIndex === i && styles.filterChipActive,
            ]}
            onPress={() => handleFilter(f.value)}
          >
            <NoxText variant="small" color={filterIndex === i ? colors.textOnAccent : colors.textSecondary}>
              {f.label}
            </NoxText>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.actions}>
        <SecondaryButton
          title="Retry failed emails"
          onPress={() => Alert.alert("Coming soon", "Retry failed deliveries from event details.")}
        />
        <SecondaryButton title="Settings" onPress={() => router.push("/settings")} />
      </View>

      {loading ? (
        <LoadingState message="Loading events…" />
      ) : events.length === 0 ? (
        <EmptyState
          title="No security events"
          description="There are no security events to display."
          action={{
            label: "Open settings",
            onPress: () => router.push("/settings"),
          }}
        />
      ) : (
        <View style={styles.eventList}>
          {events.map((event) => (
            <EventCard
              key={event.id}
              event={{
                id: event.id,
                type: event.type,
                timestamp: event.timestamp,
                photoCaptured: event.photoCaptured,
                locationCaptured: event.locationCaptured,
                emailSent: event.emailSent,
                backedUp: event.backedUp,
              }}
              onPress={() => {
                selectEvent(event);
                router.push(`/events/${event.id}`);
              }}
            />
          ))}
        </View>
      )}

      <View style={styles.danger}>
        <SecondaryButton
          title="Delete all evidence"
          onPress={() => setConfirmDeleteAll(true)}
        />
      </View>

      <ConfirmationDialog
        visible={confirmDeleteAll}
        title="Delete all evidence?"
        description="This permanently removes all security events and evidence from this device. It cannot be undone."
        confirmLabel="Delete all"
        cancelLabel="Cancel"
        destructive
        onConfirm={handleDeleteAll}
        onCancel={() => setConfirmDeleteAll(false)}
      />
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
  filterRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 8,
  },
  filterChip: {
    backgroundColor: "#17203a",
    borderWidth: 1,
    borderColor: "#1e293b",
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  filterChipActive: {
    backgroundColor: colors.accentPurple,
    borderColor: colors.accentPurple,
  },
  actions: {
    flexDirection: "row",
    gap: 8,
    marginTop: 12,
  },
  eventList: {
    gap: 10,
  },
  danger: {
    marginTop: 20,
    alignItems: "center",
  },
});

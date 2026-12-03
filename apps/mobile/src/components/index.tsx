/**
 * NOX Guard UI components library.
 * Original, premium, security-themed interface.
 */

import React, {
  ReactNode,
} from "react";
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Platform,
  Image,
  ImageSourcePropType,
  TextStyle,
  ViewStyle,
  TouchableOpacityProps,
} from "react-native";
import { theme } from "@/utils/theme";

const { colors, spacing, radius, typography, shadows } = theme;

/* ------------------------------------------------------------------ */
/* Text primitive                                                     */
/* ------------------------------------------------------------------ */

export function NoxText({
  children,
  style,
  variant = "body",
  color = colors.textPrimary,
  ...props
}: {
  children?: ReactNode;
  style?: TextStyle;
  variant?: keyof typeof typography;
  color?: string;
} & React.ComponentProps<typeof Text>) {
  return (
    <Text
      style={[
        typography[variant],
        { color },
        style,
      ]}
      {...props}
    >
      {children}
    </Text>
  );
}

/* ------------------------------------------------------------------ */
/* Buttons                                                            */
/* ------------------------------------------------------------------ */

export function PrimaryButton({
  title,
  onPress,
  disabled,
  loading,
  style,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  style?: ViewStyle;
} & TouchableOpacityProps) {
  return (
    <TouchableOpacity
      style={[
        styles.primaryButton,
        disabled && styles.buttonDisabled,
        style,
      ]}
      onPress={disabled || loading ? undefined : onPress}
      disabled={disabled || loading}
      activeOpacity={0.8}
    >
      {loading ? (
        <ActivityIndicator size="small" color={colors.textPrimary} />
      ) : (
        <NoxText variant="button" color={colors.textOnAccent}>
          {title}
        </NoxText>
      )}
    </TouchableOpacity>
  );
}

export function SecondaryButton({
  title,
  onPress,
  disabled,
  style,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  style?: ViewStyle;
} & TouchableOpacityProps) {
  return (
    <TouchableOpacity
      style={[
        styles.secondaryButton,
        disabled && styles.buttonDisabled,
        style,
      ]}
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      activeOpacity={0.8}
    >
      <NoxText variant="button" color={colors.textPrimary}>
        {title}
      </NoxText>
    </TouchableOpacity>
  );
}

/* ------------------------------------------------------------------ */
/* Cards                                                              */
/* ------------------------------------------------------------------ */

export function SecurityStatusCard({
  status,
  title,
  subtitle,
  onPress,
  icon,
}: {
  status: "protected" | "pending" | "disabled" | "unsupported";
  title: string;
  subtitle: string;
  onPress?: () => void;
  icon?: ReactNode;
}) {
  const statusConfig = {
    protected: { color: colors.success, label: "CONFIRMED" },
    pending: { color: colors.warning, label: "UNCONFIRMED" },
    disabled: { color: colors.error, label: "INACTIVE" },
    unsupported: { color: colors.warning, label: "UNSUPPORTED" },
  }[status];

  return (
    <View style={[styles.card, styles.statusCard]}>
      <View style={styles.statusCardHeader}>
        {icon}
        <View style={styles.statusBadge}>
          <NoxText variant="caption" color={statusConfig.color}>
            {statusConfig.label}
          </NoxText>
        </View>
      </View>
      <NoxText variant="h3" style={styles.cardTitle}>
        {title}
      </NoxText>
      <NoxText variant="small" color={colors.textSecondary}>
        {subtitle}
      </NoxText>
      {onPress && (
        <TouchableOpacity
          style={styles.statusCardPress}
          onPress={onPress}
          activeOpacity={0.8}
        >
          <NoxText variant="small" color={colors.accentBlue}>
            Learn more
          </NoxText>
        </TouchableOpacity>
      )}
    </View>
  );
}

export function EventCard({
  event,
  onPress,
}: {
  event: {
    id: string;
    type: string;
    timestamp: string;
    photoCaptured: boolean;
    locationCaptured: boolean;
    emailSent: boolean;
    backedUp: boolean;
  };
  onPress: () => void;
}) {
  const typeColor = (() => {
    const t = event.type as string;
    if (t.includes("unlock")) return colors.error;
    if (t.includes("photo") || t.includes("video")) return colors.accentPurple;
    if (t.includes("location")) return colors.accentBlue;
    if (t.includes("alarm")) return colors.warning;
    return colors.textSecondary;
  })();

  return (
    <TouchableOpacity
      style={[styles.card, styles.eventCard]}
      onPress={onPress}
      activeOpacity={0.8}
    >
      <View style={styles.eventCardLeft}>
        <View
          style={[
            styles.eventDot,
            { backgroundColor: typeColor },
          ]}
        />
        <View style={styles.eventCardInfo}>
          <NoxText variant="bodyMedium" style={styles.eventCardType}>
            {event.type.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}
          </NoxText>
          <NoxText variant="caption" color={colors.textMuted}>
            {new Date(event.timestamp).toLocaleString()}
          </NoxText>
        </View>
      </View>
      <View style={styles.eventCardRight}>
        <View style={styles.statusPillRow}>
          {event.photoCaptured && <Pill label="PHOTO" color={colors.accentPurple} />}
          {event.locationCaptured && <Pill label="LOCATION" color={colors.accentBlue} />}
          {event.emailSent && <Pill label="EMAIL SENT" color={colors.success} />}
          {event.backedUp && <Pill label="BACKED UP" color={colors.accentPurple} />}
        </View>
      </View>
    </TouchableOpacity>
  );
}

function Pill({ label, color }: { label: string; color: string }) {
  return (
    <View style={[styles.pill, { borderColor: color, backgroundColor: `${color}1a` }]}>
      <NoxText variant="caption" color={color} style={styles.pillText}>
        {label}
      </NoxText>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* PermissionCard                                                     */
/* ------------------------------------------------------------------ */

export function PermissionCard({
  title,
  description,
  status,
  onRequest,
}: {
  title: string;
  description: string;
  status: "granted" | "denied" | "undetermined";
  onRequest: () => void;
}) {
  const statusConfig = {
    granted: { color: colors.success, label: "GRANTED" },
    denied: { color: colors.error, label: "DENIED" },
    undetermined: { color: colors.warning, label: "NOT REQUESTED" },
  }[status];

  return (
    <View style={styles.card}>
      <View style={styles.permissionRow}>
        <View style={styles.permissionInfo}>
          <NoxText variant="bodyMedium">{title}</NoxText>
          <NoxText variant="small" color={colors.textSecondary}>
            {description}
          </NoxText>
        </View>
        <View style={styles.permissionStatus}>
          <NoxText variant="caption" color={statusConfig.color}>
            {statusConfig.label}
          </NoxText>
          <SecondaryButton
            title={status === "granted" ? "Managed" : "Request"}
            onPress={onRequest}
            style={styles.permissionButton}
          />
        </View>
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* EmailSetupCard                                                     */
/* ------------------------------------------------------------------ */

export function EmailSetupCard({
  email,
  verified,
  onChange,
  onVerify,
  onTest,
  verifying,
}: {
  email: string;
  verified: boolean;
  onChange: (value: string) => void;
  onVerify: () => void;
  onTest: () => void;
  verifying?: boolean;
}) {
  return (
    <View style={styles.card}>
      <NoxText variant="h3">Alert email</NoxText>
      <NoxText variant="small" color={colors.textSecondary}>
        Security alerts are delivered to this address.
      </NoxText>
      <View style={styles.inputRow}>
        <NoxText variant="body" style={styles.emailValue}>
          {email || "Not configured"}
        </NoxText>
        {verified ? (
          <NoxText variant="caption" color={colors.success}>
            ✓ Verified
          </NoxText>
        ) : (
          <NoxText variant="caption" color={colors.warning}>
            Not verified
          </NoxText>
        )}
      </View>
      <View style={styles.buttonRow}>
        {!verified && (
          <PrimaryButton
            title={verifying ? "Verifying…" : "Send verification"}
            onPress={onVerify}
            loading={verifying}
            style={styles.flexButton}
          />
        )}
        {verified && (
          <>
            <SecondaryButton title="Test alert" onPress={onTest} />
            <PrimaryButton
              title="Change email"
              onPress={() => {
                // handled by parent
              }}
              style={styles.flexButton}
            />
          </>
        )}
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* LocationCard                                                       */
/* ------------------------------------------------------------------ */

export function LocationCard({
  location,
  onOpenMap,
  onCapture,
  capturing,
}: {
  location: { latitude: number; longitude: number; accuracy: number; timestamp: string } | null;
  onOpenMap: () => void;
  onCapture: () => void;
  capturing?: boolean;
}) {
  const hasLocation = !!location;
  return (
    <View style={styles.card}>
      <NoxText variant="h3">Location evidence</NoxText>
      <NoxText variant="small" color={colors.textSecondary}>
        Record device location with each security event.
      </NoxText>
      {hasLocation ? (
        <View style={styles.locationInfo}>
          <NoxText variant="bodyMedium">{location.latitude.toFixed(6)}, {location.longitude.toFixed(6)}</NoxText>
          <NoxText variant="caption" color={colors.textMuted}>
            Accuracy: ±{Math.round(location.accuracy)} m · {new Date(location.timestamp).toLocaleString()}
          </NoxText>
          <SecondaryButton title="Open in map" onPress={onOpenMap} style={styles.locationButton} />
        </View>
      ) : (
        <SecondaryButton title="Capture location" onPress={onCapture} disabled={capturing} />
      )}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* EvidencePreview                                                    */
/* ------------------------------------------------------------------ */

export function EvidencePreview({
  uri,
  onDelete,
  type = "photo",
}: {
  uri: string;
  onDelete: () => void;
  type?: "photo" | "video";
}) {
  return (
    <View style={styles.evidenceContainer}>
      <Image
        source={{ uri }}
        style={styles.evidenceImage}
        resizeMode="cover"
      />
      <View style={styles.evidenceOverlay}>
        <NoxText variant="caption" color={colors.textOnAccent}>
          {type === "photo" ? "PHOTO EVIDENCE" : "VIDEO EVIDENCE"}
        </NoxText>
        <TouchableOpacity
          style={styles.deleteEvidence}
          onPress={onDelete}
          activeOpacity={0.7}
        >
          <NoxText variant="caption" color={colors.textOnAccent}>
            Delete
          </NoxText>
        </TouchableOpacity>
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* EmptyState                                                         */
/* ------------------------------------------------------------------ */

export function EmptyState({
  title,
  description,
  icon,
  action,
}: {
  title: string;
  description: string;
  icon?: ReactNode;
  action?: { label: string; onPress: () => void };
}) {
  return (
    <View style={styles.emptyState}>
      {icon && <View style={styles.emptyIcon}>{icon}</View>}
      <NoxText variant="h2" style={styles.emptyTitle}>
        {title}
      </NoxText>
      <NoxText variant="body" color={colors.textSecondary} style={styles.emptyDescription}>
        {description}
      </NoxText>
      {action && (
        <PrimaryButton title={action.label} onPress={action.onPress} style={styles.emptyAction} />
      )}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* ErrorState                                                         */
/* ------------------------------------------------------------------ */

export function ErrorState({
  title,
  description,
  onRetry,
}: {
  title: string;
  description: string;
  onRetry?: () => void;
}) {
  return (
    <View style={styles.emptyState}>
      <NoxText variant="h2" color={colors.error} style={styles.emptyTitle}>
        {title}
      </NoxText>
      <NoxText variant="body" color={colors.textSecondary} style={styles.emptyDescription}>
        {description}
      </NoxText>
      {onRetry && <PrimaryButton title="Try again" onPress={onRetry} style={styles.emptyAction} />}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* LoadingState                                                       */
/* ------------------------------------------------------------------ */

export function LoadingState({ message = "Loading…" }: { message?: string }) {
  return (
    <View style={styles.loadingContainer}>
      <ActivityIndicator size="large" color={colors.accentBlue} />
      <NoxText variant="body" color={colors.textSecondary} style={styles.loadingMessage}>
        {message}
      </NoxText>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* ConfirmationDialog                                                 */
/* ------------------------------------------------------------------ */

export function ConfirmationDialog({
  visible,
  title,
  description,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  destructive = false,
}: {
  visible: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  destructive?: boolean;
}) {
  if (!visible) return null;
  return (
    <View style={styles.dialogOverlay}>
      <View style={styles.dialog}>
        <NoxText variant="h2">{title}</NoxText>
        <NoxText variant="body" color={colors.textSecondary} style={styles.dialogDescription}>
          {description}
        </NoxText>
        <View style={styles.dialogActions}>
          <SecondaryButton
            title={cancelLabel}
            onPress={onCancel}
            style={[styles.dialogButton, { flex: 1 }] as any}
          />
          <PrimaryButton
            title={confirmLabel}
            onPress={onConfirm}
            style={[styles.dialogButton, { flex: 1, marginLeft: spacing.md }] as any}
          />
        </View>
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Styles                                                             */
/* ------------------------------------------------------------------ */

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.lg,
  },
  primaryButton: {
    backgroundColor: colors.accentPurple,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 52,
    ...shadows.md,
  },
  secondaryButton: {
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 52,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  statusCard: {
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceElevated,
  },
  statusCardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: spacing.md,
  },
  statusBadge: {
    backgroundColor: "#1e293b",
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  cardTitle: {
    marginBottom: spacing.sm,
  },
  statusCardPress: {
    marginTop: spacing.lg,
    alignItems: "flex-start",
  },
  eventCard: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: spacing.md,
  },
  eventCardLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
  },
  eventCardInfo: {
    marginLeft: spacing.sm,
  },
  eventCardType: {
    marginBottom: 2,
  },
  eventCardRight: {
    flexDirection: "row",
  },
  eventDot: {
    width: 8,
    height: 8,
    borderRadius: radius.full,
  },
  statusPillRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: radius.full,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
  },
  pillText: {
    marginLeft: 4,
  },
  permissionRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  permissionInfo: {
    flex: 1,
  },
  permissionStatus: {
    alignItems: "flex-end",
    gap: spacing.sm,
  },
  permissionButton: {
    minHeight: 40,
    paddingVertical: 6,
    paddingHorizontal: spacing.md,
  },
  inputRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginVertical: spacing.md,
  },
  emailValue: {
    flex: 1,
    color: colors.textSecondary,
  },
  buttonRow: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  flexButton: {
    flex: 1,
  },
  locationInfo: {
    marginTop: spacing.md,
    gap: spacing.xs,
  },
  locationButton: {
    minHeight: 44,
    paddingVertical: 8,
  },
  evidenceContainer: {
    position: "relative",
    width: 140,
    height: 140,
    borderRadius: radius.md,
    overflow: "hidden",
    backgroundColor: colors.surfaceInput,
  },
  evidenceImage: {
    width: "100%",
    height: "100%",
  },
  evidenceOverlay: {
    position: "absolute",
    inset: 0,
    backgroundColor: "rgba(0,0,0,0.45)",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: spacing.sm,
  },
  deleteEvidence: {
    backgroundColor: "rgba(239,68,68,0.8)",
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
  },
  emptyState: {
    alignItems: "center",
    paddingVertical: spacing.xxxl,
    gap: spacing.lg,
  },
  emptyIcon: {
    width: 80,
    height: 80,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.md,
  },
  emptyTitle: {
    marginBottom: spacing.sm,
    textAlign: "center",
  },
  emptyDescription: {
    textAlign: "center",
    maxWidth: 260,
  },
  emptyAction: {
    marginTop: spacing.lg,
    width: 180,
  },
  loadingContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.md,
  },
  loadingMessage: {
    textAlign: "center",
  },
  dialogOverlay: {
    position: "absolute",
    inset: 0,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 100,
  },
  dialog: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    width: "88%",
    maxWidth: 420,
    shadowColor: colors.accentPurple,
    shadowOpacity: 0.3,
    shadowRadius: 16,
    elevation: 16,
  },
  dialogDescription: {
    marginTop: spacing.sm,
    marginBottom: spacing.xl,
  },
  dialogActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
  },
  dialogButton: {
    minHeight: 44,
  },
});

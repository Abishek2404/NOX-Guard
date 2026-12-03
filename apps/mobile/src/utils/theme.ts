/**
 * NOX Guard design system theme.
 * Original branding: dark navy background, black surfaces, purple and electric-blue accents.
 */

export const colors = {
  // Backgrounds
  background: "#0b1020", // dark navy
  surface: "#0f172a", // black surface
  surfaceElevated: "#17203a",
  surfaceInput: "#121a2e",

  // Accents
  accentPurple: "#a855f7",
  accentBlue: "#22d3ee",
  accentElectricBlue: "#38bdf8",

  // Text
  textPrimary: "#f8fafc",
  textSecondary: "#94a3b8",
  textMuted: "#64748b",
  textOnAccent: "#ffffff",

  // Status
  success: "#22c55e",
  warning: "#f59e0b",
  error: "#ef4444",
  info: "#38bdf8",

  // Borders
  border: "#1e293b",
  borderFocus: "#a855f7",

  // Glow / security elements
  glowPurple: "rgba(168, 85, 247, 0.15)",
  glowBlue: "rgba(34, 211, 238, 0.15)",
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
};

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  full: 9999,
};

export const typography = {
  h1: { fontSize: 32, lineHeight: 40, fontWeight: "800" as const, letterSpacing: -0.5 },
  h2: { fontSize: 24, lineHeight: 32, fontWeight: "700" as const, letterSpacing: -0.5 },
  h3: { fontSize: 20, lineHeight: 28, fontWeight: "600" as const },
  body: { fontSize: 16, lineHeight: 24, fontWeight: "400" as const },
  bodyMedium: { fontSize: 16, lineHeight: 24, fontWeight: "500" as const },
  small: { fontSize: 14, lineHeight: 20, fontWeight: "400" as const },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: "400" as const },
  button: { fontSize: 16, lineHeight: 20, fontWeight: "600" as const },
};

export const shadows = {
  sm: {
    shadowColor: colors.accentPurple,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 4,
  },
  md: {
    shadowColor: colors.accentBlue,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 6,
  },
  glow: {
    shadowColor: colors.accentPurple,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 8,
  },
};

export const theme = {
  colors,
  spacing,
  radius,
  typography,
  shadows,
};

export type Theme = typeof theme;

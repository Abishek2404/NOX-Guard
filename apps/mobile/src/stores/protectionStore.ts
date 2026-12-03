/**
 * Protection store — manages protection enabled state and monitoring status.
 */

import { create } from "zustand";
import { setSetting, getSetting } from "@/services/database";
import { DEFAULT_SETTINGS } from "@/types";

export type ProtectionStatus = "disabled" | "enabling" | "enabled" | "error" | "unsupported";

interface ProtectionState {
  enabled: boolean;
  status: ProtectionStatus;
  failedAttemptThreshold: number;
  cameraEvidenceEnabled: boolean;
  locationEvidenceEnabled: boolean;
  monitoringActive: boolean;
  setEnabled: (enabled: boolean) => Promise<void>;
  setStatus: (status: ProtectionStatus) => void;
  setMonitoringActive: (active: boolean) => void;
  updateSettings: (settings: Partial<ProtectionState>) => Promise<void>;
  loadSettings: () => Promise<void>;
}

export const useProtectionStore = create<ProtectionState>((set, get) => ({
  enabled: false,
  status: "disabled",
  failedAttemptThreshold: DEFAULT_SETTINGS.failedAttemptThreshold,
  cameraEvidenceEnabled: DEFAULT_SETTINGS.cameraEvidenceEnabled,
  locationEvidenceEnabled: DEFAULT_SETTINGS.locationEvidenceEnabled,
  monitoringActive: false,

  setEnabled: async (enabled) => {
    set({ enabled, status: enabled ? "enabling" : "disabled" });
    await setSetting("protectionEnabled", enabled);
  },

  setStatus: (status) => set({ status }),

  setMonitoringActive: (active) => set({ monitoringActive: active }),

  updateSettings: async (settings) => {
    set(settings);
    if (settings.failedAttemptThreshold !== undefined) {
      await setSetting("failedAttemptThreshold", settings.failedAttemptThreshold);
    }
    if (settings.cameraEvidenceEnabled !== undefined) {
      await setSetting("cameraEvidenceEnabled", settings.cameraEvidenceEnabled);
    }
    if (settings.locationEvidenceEnabled !== undefined) {
      await setSetting("locationEvidenceEnabled", settings.locationEvidenceEnabled);
    }
    if (settings.enabled !== undefined) {
      await setSetting("protectionEnabled", settings.enabled);
    }
  },

  loadSettings: async () => {
    const [enabled, threshold, camera, location] = await Promise.all([
      getSetting("protectionEnabled", false),
      getSetting("failedAttemptThreshold", DEFAULT_SETTINGS.failedAttemptThreshold),
      getSetting("cameraEvidenceEnabled", DEFAULT_SETTINGS.cameraEvidenceEnabled),
      getSetting("locationEvidenceEnabled", DEFAULT_SETTINGS.locationEvidenceEnabled),
    ]);
    set({
      enabled: enabled === true,
      failedAttemptThreshold: threshold as number,
      cameraEvidenceEnabled: camera === true,
      locationEvidenceEnabled: location === true,
      status: enabled === true ? "enabled" : "disabled",
    });
  },
}));

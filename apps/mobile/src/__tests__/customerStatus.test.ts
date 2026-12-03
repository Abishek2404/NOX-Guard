/**
 * Phase 4 customer status helpers.
 *
 * These tests lock in the product rule that protection is only described as
 * confirmed when both the native monitor and a recent backend report agree.
 */

import {
  accountStatusLabel,
  describeProtection,
  isReportFresh,
  registrationStatusTone,
} from "@/utils/customerStatus";

const NOW = new Date("2026-12-02T10:00:00.000Z").getTime();
const FRESH = new Date("2026-12-02T09:55:00.000Z").toISOString();
const STALE = new Date("2026-12-02T09:00:00.000Z").toISOString();

function inspect(overrides: Parameters<typeof describeProtection>[0]) {
  return describeProtection({ now: NOW, ...overrides });
}

describe("isReportFresh", () => {
  it("accepts a report inside the window and rejects an older one", () => {
    expect(isReportFresh(FRESH, NOW)).toBe(true);
    expect(isReportFresh(STALE, NOW)).toBe(false);
    expect(isReportFresh(null, NOW)).toBe(false);
    expect(isReportFresh("not-a-date", NOW)).toBe(false);
  });
});

describe("describeProtection", () => {
  it("confirms only when the native monitor is active and the report is fresh", () => {
    const result = inspect({
      hasLinkedDevice: true,
      backendReportedEnabled: true,
      backendReportedAt: FRESH,
      nativeSupported: true,
      nativeActive: true,
    });

    expect(result.level).toBe("confirmed");
    expect(result.confirmed).toBe(true);
  });

  it("never confirms on native state alone", () => {
    const result = inspect({
      hasLinkedDevice: true,
      backendReportedEnabled: false,
      backendReportedAt: null,
      nativeSupported: true,
      nativeActive: true,
    });

    expect(result.level).toBe("local_only");
    expect(result.confirmed).toBe(false);
    expect(result.detail.toLowerCase()).toContain("not confirmed");
  });

  it("does not treat a stale backend report as confirmation", () => {
    const result = inspect({
      hasLinkedDevice: true,
      backendReportedEnabled: true,
      backendReportedAt: STALE,
      nativeSupported: true,
      nativeActive: true,
    });

    expect(result.level).toBe("local_only");
    expect(result.confirmed).toBe(false);
    expect(result.detail.toLowerCase()).toContain("stale");
  });

  it("reports not monitoring when the backend says enabled but native is off", () => {
    const result = inspect({
      hasLinkedDevice: true,
      backendReportedEnabled: true,
      backendReportedAt: FRESH,
      nativeSupported: true,
      nativeActive: false,
    });

    expect(result.level).toBe("not_reporting");
    expect(result.confirmed).toBe(false);
  });

  it("reports protection off when neither side confirms", () => {
    const result = inspect({
      hasLinkedDevice: true,
      backendReportedEnabled: false,
      backendReportedAt: null,
      nativeSupported: true,
      nativeActive: false,
    });

    expect(result.level).toBe("off");
    expect(result.confirmed).toBe(false);
  });

  it("keeps unsupported builds unsupported even with a backend report", () => {
    const result = inspect({
      hasLinkedDevice: true,
      backendReportedEnabled: true,
      backendReportedAt: FRESH,
      nativeSupported: false,
      nativeActive: false,
    });

    expect(result.level).toBe("unsupported");
    expect(result.confirmed).toBe(false);
  });

  it("does not guess when the native state is unavailable", () => {
    const result = inspect({
      hasLinkedDevice: true,
      backendReportedEnabled: true,
      backendReportedAt: FRESH,
      nativeSupported: null,
      nativeActive: null,
    });

    expect(result.level).toBe("unknown");
    expect(result.confirmed).toBe(false);
  });

  it("shows an honest no-device state", () => {
    const inactive = inspect({
      hasLinkedDevice: false,
      backendReportedEnabled: null,
      backendReportedAt: null,
      nativeSupported: true,
      nativeActive: false,
    });
    expect(inactive.level).toBe("unknown");
    expect(inactive.title).toBe("No linked device");

    const active = inspect({
      hasLinkedDevice: false,
      backendReportedEnabled: null,
      backendReportedAt: null,
      nativeSupported: true,
      nativeActive: true,
    });
    expect(active.level).toBe("local_only");
    expect(active.confirmed).toBe(false);
  });

  it("maps registration statuses to display tones", () => {
    expect(registrationStatusTone("ACTIVATED")).toBe("ok");
    expect(registrationStatusTone("WAITING_FOR_ACTIVATION")).toBe("pending");
    expect(registrationStatusTone("SMS_SENT")).toBe("pending");
    expect(registrationStatusTone("EXPIRED")).toBe("danger");
    expect(registrationStatusTone("REVOKED")).toBe("danger");
    expect(registrationStatusTone("REJECTED")).toBe("danger");
    expect(registrationStatusTone("DRAFT")).toBe("neutral");
  });

  it("labels account status without implying protection", () => {
    expect(accountStatusLabel("ACTIVE")).toBe("Active");
    expect(accountStatusLabel("SUSPENDED")).toBe("Suspended");
  });
});

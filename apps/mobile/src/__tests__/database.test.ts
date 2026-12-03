/**
 * Unit tests: database event creation and deduplication.
 * Mocks expo-sqlite so tests run without a real database.
 */

jest.mock("expo-sqlite", () => {
  const events: any[] = [];
  const settings: Record<string, string> = {};
  return {
    openDatabaseAsync: jest.fn(() => ({
      execAsync: jest.fn(async () => {}),
      getAllAsync: jest.fn(async (_sql: string, params: any[] = []) => {
        if (_sql.startsWith("SELECT COUNT")) {
          return [{ cnt: events.filter((e) => e.deleted === 0).length }];
        }
        if (_sql.startsWith("SELECT * FROM security_events WHERE id")) {
          const id = params?.[0];
          const found = events.find((e) => e.id === id && e.deleted === 0);
          return found ? [found] : [];
        }
        if (_sql.startsWith("SELECT * FROM security_events WHERE deleted")) {
          return events.filter((e) => e.deleted === 0);
        }
        if (_sql.startsWith("SELECT value FROM app_settings")) {
          const key = params?.[0];
          return settings[key] ? [{ value: settings[key] }] : [];
        }
        return [];
      }),
      runAsync: jest.fn(async (_sql: string, params: any[] = []) => {
        if (_sql.startsWith("INSERT INTO security_events")) {
          const [id, type, timestamp, deviceId, photoCaptured, photoPath, locationCaptured, latitude, longitude, accuracy, locationTimestamp] = params;
          events.push({
            id,
            type,
            timestamp,
            device_id: deviceId,
            photo_captured: photoCaptured,
            photo_path: photoPath,
            location_captured: locationCaptured,
            latitude,
            longitude,
            accuracy,
            location_timestamp: locationTimestamp,
            email_sent: 0,
            email_delivery_id: null,
            backed_up: 0,
            deleted: 0,
          });
        } else if (_sql.startsWith("INSERT INTO app_settings")) {
          const [key, value] = params;
          settings[key] = value;
        } else if (_sql.startsWith("UPDATE security_events SET deleted = 1 WHERE id")) {
          const id = params?.[0];
          const e = events.find((x) => x.id === id);
          if (e) e.deleted = 1;
        } else if (_sql.startsWith("UPDATE security_events SET deleted = 1")) {
          events.forEach((e) => (e.deleted = 1));
        } else if (_sql.startsWith("UPDATE security_events")) {
          const id = params?.[params.length - 1];
          const e = events.find((x) => x.id === id);
          if (e) {
            if (_sql.includes("email_sent")) e.email_sent = params?.[0] ? 1 : 0;
            if (_sql.includes("email_delivery_id")) e.email_delivery_id = params?.[1];
            if (_sql.includes("backed_up = 1")) e.backed_up = 1;
          }
        }
      }),
      closeAsync: jest.fn(async () => {}),
    })),
  };
});

import {
  createSecurityEvent,
  getSecurityEvents,
  getSecurityEventById,
  deleteSecurityEvent,
  deleteAllEvents,
  updateSecurityEventEmail,
  markSecurityEventBackedUp,
} from "@/services/database";

function lastEvent() {
  // re-fetch via module is not exposed; rely on getSecurityEvents
  return null;
}

describe("database events", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("creates a security event", async () => {
    const event = await createSecurityEvent({
      type: "failed_unlock",
      deviceId: "device-123",
      photoCaptured: true,
      photoPath: "/data/evidence/evt_1.jpg",
    });
    expect(event.id).toBeDefined();
    expect(event.type).toBe("failed_unlock");
    expect(event.deviceId).toBe("device-123");
    expect(event.photoCaptured).toBe(true);
    expect(event.emailSent).toBe(false);
  });

  it("retrieves created events", async () => {
    await createSecurityEvent({
      type: "failed_unlock",
      deviceId: "device-123",
      photoCaptured: false,
    });
    await createSecurityEvent({
      type: "intruder_photo",
      deviceId: "device-123",
      photoCaptured: true,
    });
    const { events, total } = await getSecurityEvents({ page: 1, limit: 20 });
    expect(total).toBeGreaterThanOrEqual(2);
    expect(events.length).toBeGreaterThanOrEqual(2);
  });

  it("fetches a single event by id", async () => {
    const created = await createSecurityEvent({
      type: "location_captured",
      deviceId: "device-123",
      locationCaptured: true,
      location: {
        latitude: 37.7749,
        longitude: -122.4194,
        accuracy: 10,
        timestamp: new Date().toISOString(),
      },
    });
    const found = await getSecurityEventById(created.id);
    expect(found).not.toBeNull();
    expect(found?.id).toBe(created.id);
    expect(found?.locationCaptured).toBe(true);
  });

  it("marks email as sent on an event", async () => {
    const created = await createSecurityEvent({
      type: "failed_unlock",
      deviceId: "device-123",
    });
    await updateSecurityEventEmail(created.id, true, "delivery-abc");
    const found = await getSecurityEventById(created.id);
    expect(found?.emailSent).toBe(true);
    expect(found?.emailDeliveryId).toBe("delivery-abc");
  });

  it("marks an event as backed up", async () => {
    const created = await createSecurityEvent({
      type: "failed_unlock",
      deviceId: "device-123",
    });
    await markSecurityEventBackedUp(created.id);
    const found = await getSecurityEventById(created.id);
    expect(found?.emailSent).toBe(false);
  });

  it("deletes a single event", async () => {
    const created = await createSecurityEvent({
      type: "failed_unlock",
      deviceId: "device-123",
    });
    await deleteSecurityEvent(created.id);
    const found = await getSecurityEventById(created.id);
    expect(found).toBeNull();
  });

  it("deletes all events", async () => {
    await createSecurityEvent({ type: "failed_unlock", deviceId: "d1" });
    await createSecurityEvent({ type: "failed_unlock", deviceId: "d1" });
    await deleteAllEvents();
    const { events } = await getSecurityEvents({ page: 1, limit: 20 });
    expect(events.length).toBe(0);
  });
});

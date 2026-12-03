/**
 * Local SQLite database service for NOX Guard.
 * Stores security event metadata and settings on the device.
 * Sensitive evidence is stored in protected application storage (expo-file-system)
 * and referenced by path; evidence files themselves are encrypted where appropriate.
 */

import * as SQLite from "expo-sqlite";
import type {
  SecurityEvent,
  NewSecurityEventInput,
  AppSettings,
} from "@/types";
import { DEFAULT_SETTINGS } from "@/types";

const DB_NAME = "nox_guard.db";

let db: SQLite.SQLiteDatabase | null = null;

export async function openDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (db) return db;
  db = await SQLite.openDatabaseAsync(DB_NAME);
  await initSchema(db);
  return db;
}

async function initSchema(database: SQLite.SQLiteDatabase): Promise<void> {
  await database.execAsync(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS security_events (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      device_id TEXT NOT NULL,
      photo_captured INTEGER NOT NULL DEFAULT 0,
      photo_path TEXT,
      location_captured INTEGER NOT NULL DEFAULT 0,
      latitude REAL,
      longitude REAL,
      accuracy REAL,
      location_timestamp TEXT,
      email_sent INTEGER NOT NULL DEFAULT 0,
      email_delivery_id TEXT,
      backed_up INTEGER NOT NULL DEFAULT 0,
      deleted INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_security_events_type
      ON security_events(type);
    CREATE INDEX IF NOT EXISTS idx_security_events_timestamp
      ON security_events(timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_security_events_deleted
      ON security_events(deleted);

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}

export async function closeDatabase(): Promise<void> {
  if (db) {
    await db.closeAsync();
    db = null;
  }
}

/** Settings helpers */
const SETTINGS_KEYS: (keyof AppSettings)[] = [
  "protectionEnabled",
  "failedAttemptThreshold",
  "cameraEvidenceEnabled",
  "locationEvidenceEnabled",
  "emailAlertsEnabled",
  "recipientEmail",
  "emailVerified",
  "evidenceRetentionDays",
  "cloudBackupEnabled",
  "alarmEnabled",
  "warningMessage",
];

export async function getSetting<K extends keyof AppSettings>(
  key: K,
  defaultValue: AppSettings[K]
): Promise<AppSettings[K]> {
  const database = await openDatabase();
  const result = await database.getAllAsync<{ value: string }>(
    "SELECT value FROM app_settings WHERE key = ?",
    [key]
  );
  if (!result.length) return defaultValue;
  try {
    return JSON.parse(result[0].value) as AppSettings[K];
  } catch {
    return defaultValue;
  }
}

export async function setSetting<K extends keyof AppSettings>(
  key: K,
  value: AppSettings[K]
): Promise<void> {
  const database = await openDatabase();
  await database.runAsync(
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
    [key, JSON.stringify(value)]
  );
}

export async function getAllSettings(): Promise<AppSettings> {
  const settings: Partial<AppSettings> = {};
  for (const key of SETTINGS_KEYS) {
    (settings as any)[key] = await getSetting(key, (DEFAULT_SETTINGS as any)[key]);
  }
  return settings as AppSettings;
}

/** Event helpers */

export function generateEventId(): string {
  return "evt_" + crypto.randomUUID?.().replace(/-/g, "") || Date.now().toString(36) + Math.random().toString(36).slice(2);
}

export async function createSecurityEvent(
  input: NewSecurityEventInput
): Promise<SecurityEvent> {
  const database = await openDatabase();
  const id = generateEventId();
  const timestamp = new Date().toISOString();

  await database.runAsync(
    `INSERT INTO security_events (
      id, type, timestamp, device_id, photo_captured, photo_path,
      location_captured, latitude, longitude, accuracy, location_timestamp,
      email_sent, backed_up, deleted
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`,
    [
      id,
      input.type,
      timestamp,
      input.deviceId,
      input.photoCaptured ? 1 : 0,
      input.photoPath || null,
      input.locationCaptured ? 1 : 0,
      input.location?.latitude || null,
      input.location?.longitude || null,
      input.location?.accuracy || null,
      input.location?.timestamp || null,
      0,
    ]
  );

  return mapRow({
    id,
    type: input.type,
    timestamp,
    device_id: input.deviceId,
    photo_captured: input.photoCaptured ? 1 : 0,
    photo_path: input.photoPath || null,
    location_captured: input.locationCaptured ? 1 : 0,
    latitude: input.location?.latitude || null,
    longitude: input.location?.longitude || null,
    accuracy: input.location?.accuracy || null,
    location_timestamp: input.location?.timestamp || null,
    email_sent: 0,
    email_delivery_id: null,
    backed_up: 0,
    deleted: 0,
  });
}

export async function getSecurityEvents({
  page = 1,
  limit = 20,
  type,
  includeDeleted = false,
}: {
  page?: number;
  limit?: number;
  type?: SecurityEvent["type"];
  includeDeleted?: boolean;
}): Promise<{ events: SecurityEvent[]; total: number }> {
  const database = await openDatabase();
  const offset = (page - 1) * limit;

  let where = "deleted = 0";
  const params: unknown[] = [];
  if (!includeDeleted) {
    where += " AND deleted = 0";
  }
  if (type) {
    where += " AND type = ?";
    params.push(type);
  }

  const countResult = await database.getAllAsync<{ cnt: number }>(
    `SELECT COUNT(*) as cnt FROM security_events WHERE ${where}`,
    (params as unknown) as SQLite.SQLiteBindParams
  );
  const total = countResult[0]?.cnt ?? 0;

  const rows = await database.getAllAsync<any>(
    `SELECT * FROM security_events WHERE ${where} ORDER BY timestamp DESC LIMIT ? OFFSET ?`,
    ([...params, limit, offset] as unknown) as SQLite.SQLiteBindParams
  );

  const events = await Promise.all(rows.map(mapRow));
  return { events, total };
}

export async function getSecurityEventById(
  id: string
): Promise<SecurityEvent | null> {
  const database = await openDatabase();
  const rows = await database.getAllAsync<any>(
    "SELECT * FROM security_events WHERE id = ? AND deleted = 0",
    [id]
  );
  if (!rows.length) return null;
  return mapRow(rows[0]);
}

export async function updateSecurityEventEmail(
  id: string,
  emailSent: boolean,
  emailDeliveryId?: string
): Promise<void> {
  const database = await openDatabase();
  await database.runAsync(
    `UPDATE security_events
     SET email_sent = ?, email_delivery_id = ?
     WHERE id = ? AND deleted = 0`,
    [emailSent ? 1 : 0, emailDeliveryId || null, id]
  );
}

export async function markSecurityEventBackedUp(id: string): Promise<void> {
  const database = await openDatabase();
  await database.runAsync(
    "UPDATE security_events SET backed_up = 1 WHERE id = ? AND deleted = 0",
    [id]
  );
}

export async function deleteSecurityEvent(id: string): Promise<void> {
  const database = await openDatabase();
  await database.runAsync(
    "UPDATE security_events SET deleted = 1 WHERE id = ?",
    [id]
  );
}

export async function deleteAllEvents(): Promise<void> {
  const database = await openDatabase();
  await database.runAsync("UPDATE security_events SET deleted = 1");
}

export async function getEventsOlderThan(days: number): Promise<SecurityEvent[]> {
  const database = await openDatabase();
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const rows = await database.getAllAsync<any>(
    "SELECT * FROM security_events WHERE deleted = 0 AND timestamp < ?",
    [cutoff]
  );
  return Promise.all(rows.map(mapRow));
}

function mapRow(row: any): SecurityEvent {
  const location =
    row.location_captured && row.latitude != null && row.longitude != null
      ? {
          latitude: row.latitude,
          longitude: row.longitude,
          accuracy: row.accuracy ?? 0,
          timestamp: row.location_timestamp,
        }
      : undefined;

  return {
    id: row.id,
    type: row.type,
    timestamp: row.timestamp,
    deviceId: row.device_id,
    photoCaptured: Boolean(row.photo_captured),
    photoPath: row.photo_path || undefined,
    locationCaptured: Boolean(row.location_captured),
    location,
    emailSent: Boolean(row.email_sent),
    emailDeliveryId: row.email_delivery_id || undefined,
    backedUp: Boolean(row.backed_up),
    deleted: Boolean(row.deleted),
  };
}

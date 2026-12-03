/**
 * SecurityEvent repository — data access for security events.
 */

import { db } from "@/services/db";
import type { SecurityEventType } from "@nox-guard/shared";

export async function createSecurityEvent(data: {
  type: SecurityEventType;
  deviceId: string;
  photoCaptured?: boolean;
  photoPath?: string;
  locationCaptured?: boolean;
  latitude?: number | null;
  longitude?: number | null;
  accuracy?: number | null;
  locationTimestamp?: Date | null;
}) {
  return db.securityEvent.create({
    data: {
      type: data.type,
      deviceId: data.deviceId,
      photoCaptured: data.photoCaptured ?? false,
      photoPath: data.photoPath ?? null,
      locationCaptured: data.locationCaptured ?? false,
      latitude: data.latitude ?? null,
      longitude: data.longitude ?? null,
      accuracy: data.accuracy ?? null,
      locationTimestamp: data.locationTimestamp ?? null,
    },
  });
}

export async function getSecurityEvents({
  page = 1,
  limit = 20,
  type,
  deviceId,
  customerId,
}: {
  page?: number;
  limit?: number;
  type?: SecurityEventType;
  deviceId?: string;
  customerId?: string;
}) {
  const skip = (page - 1) * limit;
  const where: any = { deleted: false };
  if (type) where.type = type;
  if (deviceId) where.deviceId = deviceId;
  if (customerId) where.device = { customerId };

  const [data, total] = await Promise.all([
    db.securityEvent.findMany({
      where,
      orderBy: { timestamp: "desc" },
      skip,
      take: limit,
      include: { evidenceAssets: true, emailDeliveries: true },
    }),
    db.securityEvent.count({ where }),
  ]);

  return { events: data, total };
}

export async function getSecurityEventById(id: string) {
  return db.securityEvent.findUnique({
    where: { id },
    include: { evidenceAssets: true, emailDeliveries: true, device: true },
  });
}

export async function updateSecurityEventEmail(
  id: string,
  emailSent: boolean,
  emailDeliveryId?: string | null
) {
  return db.securityEvent.update({
    where: { id },
    data: {
      emailSent,
      emailDeliveryId: emailDeliveryId ?? null,
    },
  });
}

export async function markSecurityEventBackedUp(id: string) {
  return db.securityEvent.update({
    where: { id },
    data: { backedUp: true },
  });
}

export async function softDeleteSecurityEvent(id: string) {
  return db.securityEvent.update({
    where: { id },
    data: { deleted: true },
  });
}

export async function softDeleteAllSecurityEvents() {
  return db.securityEvent.updateMany({
    data: { deleted: true },
  });
}

export async function getEventsOlderThan(days: number) {
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return db.securityEvent.findMany({
    where: { deleted: false, timestamp: { lt: cutoff } },
  });
}

export async function getDeviceRegistration(deviceId: string) {
  return db.deviceRegistration.findUnique({ where: { deviceId } });
}

export async function upsertDeviceRegistration(data: {
  deviceId: string;
  deviceModel: string;
  deviceManufacturer: string;
  osVersion: string;
  sdkVersion: number;
}) {
  return db.deviceRegistration.upsert({
    where: { deviceId: data.deviceId },
    update: {
      deviceModel: data.deviceModel,
      deviceManufacturer: data.deviceManufacturer,
      osVersion: data.osVersion,
      sdkVersion: data.sdkVersion,
      updatedAt: new Date(),
    },
    create: {
      deviceId: data.deviceId,
      deviceModel: data.deviceModel,
      deviceManufacturer: data.deviceManufacturer,
      osVersion: data.osVersion,
      sdkVersion: data.sdkVersion,
    },
  });
}

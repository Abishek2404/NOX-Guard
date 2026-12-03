/**
 * Evidence route — upload evidence assets to private S3-compatible storage.
 * Returns an expiring signed download URL; never a public URL.
 */

import { FastifyInstance } from "fastify";
import { z } from "zod";
import { uploadEvidence, getSignedDownloadUrl } from "@/services/storage";
import { getSecurityEventById } from "@/repositories/securityEvent";
import { db } from "@/services/db";
import { authenticate } from "@/middleware/auth";

const uploadSchema = z.object({
  eventId: z.string().min(1),
  type: z.enum(["photo", "video"]),
});

export default async function evidenceRoutes(app: FastifyInstance) {
  app.post(
    "/upload",
    { preHandler: authenticate },
    async (request, reply) => {
      const parts = request.parts();
      let eventId = "";
      let type = "photo";
      let file: any = null;

      for await (const part of parts) {
        if (part.type === "file") {
          file = part;
        } else {
          const value = (part as any).value;
          if (part.fieldname === "eventId") eventId = String(value);
          if (part.fieldname === "type") type = String(value);
        }
      }

      if (!file) {
        return reply.status(400).send({ error: "No file provided" });
      }

      const parsed = uploadSchema.parse({ eventId, type });

      // Authorization: only the owning device/customer or staff may attach
      // evidence to an event.
      if (!request.user && !request.device) {
        return reply.status(401).send({ error: "Authentication required" });
      }
      if (request.user?.role === "SALESPERSON") {
        return reply
          .status(403)
          .send({ error: "Salesperson device access is not enabled yet" });
      }
      const event = await getSecurityEventById(parsed.eventId);
      if (!event) {
        return reply.status(404).send({ error: "Event not found" });
      }
      if (request.device && event.deviceId !== request.device.deviceId) {
        return reply.status(403).send({ error: "Forbidden" });
      }
      if (
        request.user?.role === "CUSTOMER" &&
        event.device?.customerId !== request.user.sub
      ) {
        return reply.status(403).send({ error: "Forbidden" });
      }

      const chunks: Buffer[] = [];
      for await (const chunk of file.file) {
        chunks.push(Buffer.from(chunk));
      }
      const buffer = Buffer.concat(chunks);

      const key = `evidence/${parsed.eventId}/${Date.now()}_${file.filename}`;

      await uploadEvidence({
        key,
        body: buffer,
        contentType: file.mimetype || "application/octet-stream",
      });

      const asset = await db.evidenceAsset.create({
        data: {
          eventId: parsed.eventId,
          type: parsed.type,
          localPath: key,
          cloudKey: key,
          encrypted: false,
          size: buffer.length,
          mimeType: file.mimetype || "application/octet-stream",
        },
      });

      const { url, expiresIn } = await getSignedDownloadUrl({ key, expiresIn: 900 });

      await db.evidenceAsset.update({
        where: { id: asset.id },
        data: { cloudUrl: url },
      });

      return reply.status(201).send({
        evidenceId: asset.id,
        cloudKey: key,
        signedUrl: url,
        expiresIn,
        message: "Evidence uploaded privately. Use the signed URL to download (expires).",
      });
    }
  );
}

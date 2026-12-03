/**
 * Evidence storage service — S3-compatible private object storage.
 * Evidence is stored privately and accessed via expiring signed URLs.
 * Never exposes public URLs for evidence.
 */

import { S3 } from "aws-sdk";
import { config } from "@/config/env";

const s3 = new S3({
  endpoint: process.env.EVIDENCE_STORAGE_ENDPOINT, // optional, for S3-compatible (e.g. MinIO)
  region: config.evidenceStorageRegion,
  accessKeyId: config.evidenceStorageAccessKey,
  secretAccessKey: config.evidenceStorageSecretKey,
  s3ForcePathStyle: Boolean(process.env.EVIDENCE_STORAGE_ENDPOINT),
  signatureVersion: "v4",
});

export async function uploadEvidence({
  key,
  body,
  contentType,
}: {
  key: string;
  body: Buffer | string;
  contentType: string;
}) {
  await s3
    .putObject({
      Bucket: config.evidenceStorageBucket,
      Key: key,
      Body: body,
      ContentType: contentType,
      ServerSideEncryption: "AES256",
    })
    .promise();

  return { key };
}

export async function getSignedDownloadUrl({
  key,
  expiresIn = 900, // 15 minutes default
}: {
  key: string;
  expiresIn?: number;
}) {
  const url = s3.getSignedUrl("getObject", {
    Bucket: config.evidenceStorageBucket,
    Key: key,
    Expires: expiresIn,
  });
  return { url, expiresIn };
}

export async function deleteEvidenceObject({ key }: { key: string }) {
  await s3
    .deleteObject({ Bucket: config.evidenceStorageBucket, Key: key })
    .promise();
}

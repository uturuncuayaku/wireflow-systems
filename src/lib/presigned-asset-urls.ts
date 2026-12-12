/**
 * @file src/lib/presigned-asset-urls.ts
 * @description RBAC-gated presigned PUT upload and GET download URL service for document assets.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import type { PrismaClient } from "@prisma/client";
import {
  authorizeDocumentAction,
  type CallerSession,
} from "./document-authz";
import {
  expectedAssetKeyPrefix,
  MAX_ASSET_SIZE_BYTES,
} from "./asset-ref-service";

export interface PresignRequest {
  method: "PUT" | "GET";
  bucket: string;
  key: string;
  contentType?: string;
  expiresInSec: number;
}

export interface PresignedUrlSigner {
  sign(req: PresignRequest): Promise<string>;
}

export const ALLOWED_UPLOAD_CONTENT_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/svg+xml",
  "application/pdf",
  "text/plain",
]);

export const MAX_PRESIGN_TTL_SEC = 900;

export async function createPresignedUploadUrl(
  prisma: PrismaClient,
  signer: PresignedUrlSigner,
  session: CallerSession | null,
  input: {
    bucket: string;
    documentId: string;
    fileName: string;
    contentType: string;
    sizeBytes: number;
    expiresInSec?: number;
  }
) {
  const authz = await authorizeDocumentAction(
    prisma,
    session,
    input.documentId,
    "edit"
  );
  if (!authz.ok) {
    return authz;
  }

  if (!ALLOWED_UPLOAD_CONTENT_TYPES.has(input.contentType)) {
    return {
      ok: false as const,
      status: 400 as const,
      error: `Unsupported contentType: ${input.contentType}`,
    };
  }

  if (
    !Number.isInteger(input.sizeBytes) ||
    input.sizeBytes <= 0 ||
    input.sizeBytes > MAX_ASSET_SIZE_BYTES
  ) {
    return {
      ok: false as const,
      status: 400 as const,
      error: "Invalid sizeBytes for presigned upload",
    };
  }

  const sanitizedFileName = input.fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
  if (!sanitizedFileName || sanitizedFileName.includes("..")) {
    return {
      ok: false as const,
      status: 400 as const,
      error: "Invalid fileName",
    };
  }

  const ttl = input.expiresInSec ?? 300;
  if (!Number.isInteger(ttl) || ttl <= 0 || ttl > MAX_PRESIGN_TTL_SEC) {
    return {
      ok: false as const,
      status: 400 as const,
      error: `expiresInSec must be between 1 and ${MAX_PRESIGN_TTL_SEC}`,
    };
  }

  const key = `${expectedAssetKeyPrefix(input.documentId)}${sanitizedFileName}`;
  const url = await signer.sign({
    method: "PUT",
    bucket: input.bucket,
    key,
    contentType: input.contentType,
    expiresInSec: ttl,
  });

  return {
    ok: true as const,
    status: 200 as const,
    data: {
      url,
      method: "PUT" as const,
      bucket: input.bucket,
      key,
      expiresInSec: ttl,
    },
  };
}

export async function createPresignedDownloadUrl(
  prisma: PrismaClient,
  signer: PresignedUrlSigner,
  session: CallerSession | null,
  input: {
    bucket: string;
    assetId: string;
    expiresInSec?: number;
  }
) {
  if (!session?.sub) {
    return {
      ok: false as const,
      status: 401 as const,
      error: "Authentication required",
    };
  }

  const asset = await prisma.assetRef.findUnique({
    where: { id: input.assetId },
  });

  if (!asset) {
    return {
      ok: false as const,
      status: 404 as const,
      error: "AssetRef not found",
    };
  }

  const authz = await authorizeDocumentAction(
    prisma,
    session,
    asset.documentId,
    "read"
  );
  if (!authz.ok) {
    return authz;
  }

  const ttl = input.expiresInSec ?? 120;
  if (!Number.isInteger(ttl) || ttl <= 0 || ttl > MAX_PRESIGN_TTL_SEC) {
    return {
      ok: false as const,
      status: 400 as const,
      error: `expiresInSec must be between 1 and ${MAX_PRESIGN_TTL_SEC}`,
    };
  }

  const url = await signer.sign({
    method: "GET",
    bucket: input.bucket,
    key: asset.s3Key,
    expiresInSec: ttl,
  });

  return {
    ok: true as const,
    status: 200 as const,
    data: {
      url,
      method: "GET" as const,
      bucket: input.bucket,
      key: asset.s3Key,
      expiresInSec: ttl,
    },
  };
}

/**
 * @file src/lib/asset-ref-service.ts
 * @description Server-side AssetRef persistence and constant-time SHA-256 object integrity verification.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { createHash, timingSafeEqual } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import {
  authorizeDocumentAction,
  type CallerSession,
} from "./document-authz";

export interface ObjectStoreReader {
  getBytes(s3Key: string): Promise<Uint8Array | null>;
}

export const MAX_ASSET_SIZE_BYTES = 10 * 1024 * 1024;

export function computeSha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function isValidSha256Hex(digest: string): boolean {
  return /^[0-9a-f]{64}$/.test(digest);
}

export function digestsMatchConstantTime(
  expectedHex: string,
  actualHex: string
): boolean {
  if (!isValidSha256Hex(expectedHex) || !isValidSha256Hex(actualHex)) {
    return false;
  }
  const a = Buffer.from(expectedHex, "utf8");
  const b = Buffer.from(actualHex, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function expectedAssetKeyPrefix(documentId: string): string {
  return `editor/docs/${documentId}/`;
}

export async function createDocumentAssetRef(
  prisma: PrismaClient,
  session: CallerSession | null,
  input: {
    documentId: string;
    s3Key: string;
    sha256: string;
    sizeBytes: number;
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

  const requiredPrefix = expectedAssetKeyPrefix(input.documentId);
  if (!input.s3Key.startsWith(requiredPrefix) || input.s3Key.includes("..")) {
    return {
      ok: false as const,
      status: 400 as const,
      error: `s3Key must start with ${requiredPrefix} and contain no traversal`,
    };
  }

  if (!isValidSha256Hex(input.sha256)) {
    return {
      ok: false as const,
      status: 400 as const,
      error: "sha256 must be a 64-character lowercase hex digest",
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
      error: "sizeBytes out of allowed range",
    };
  }

  const asset = await prisma.assetRef.create({
    data: {
      documentId: input.documentId,
      s3Key: input.s3Key,
      sha256: input.sha256,
      sizeBytes: input.sizeBytes,
    },
  });

  return { ok: true as const, status: 201 as const, data: asset };
}

export async function verifyAssetIntegrityForCaller(
  prisma: PrismaClient,
  objectStore: ObjectStoreReader,
  session: CallerSession | null,
  assetId: string
) {
  if (!session?.sub) {
    return {
      ok: false as const,
      status: 401 as const,
      error: "Authentication required",
    };
  }

  const asset = await prisma.assetRef.findUnique({
    where: { id: assetId },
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

  const bytes = await objectStore.getBytes(asset.s3Key);
  if (!bytes) {
    return {
      ok: false as const,
      status: 404 as const,
      error: "Backing S3 object not found",
    };
  }

  if (bytes.byteLength !== asset.sizeBytes) {
    return {
      ok: false as const,
      status: 422 as const,
      error: "Object byte length does not match AssetRef sizeBytes",
    };
  }

  const actualSha256 = computeSha256Hex(bytes);
  if (!digestsMatchConstantTime(asset.sha256, actualSha256)) {
    return {
      ok: false as const,
      status: 422 as const,
      error: "SHA-256 digest mismatch",
    };
  }

  return {
    ok: true as const,
    status: 200 as const,
    data: {
      assetId: asset.id,
      s3Key: asset.s3Key,
      sha256: actualSha256,
      sizeBytes: bytes.byteLength,
      verified: true,
    },
  };
}

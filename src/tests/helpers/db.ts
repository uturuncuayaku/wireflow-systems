/**
 * @file src/tests/helpers/db.ts
 * @description Shared Prisma test fixture tracker and foreign-key-safe cleanup helpers.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";

export interface TestFixtureIds {
  userIds: string[];
  documentIds: string[];
  assetRefIds: string[];
}

export function createFixtureTracker(): TestFixtureIds {
  return { userIds: [], documentIds: [], assetRefIds: [] };
}

export async function createTestUser(
  prisma: PrismaClient,
  tracker: TestFixtureIds,
  overrides: { name?: string; email?: string; keycloakSub?: string | null } = {}
) {
  const tag = randomUUID().slice(0, 8);
  const user = await prisma.user.create({
    data: {
      name: overrides.name ?? `Test User ${tag}`,
      email: overrides.email ?? `test-${tag}@wireflow.local`,
      keycloakSub:
        overrides.keycloakSub !== undefined
          ? overrides.keycloakSub
          : `kc-${tag}`,
    },
  });
  tracker.userIds.push(user.id);
  return user;
}

export async function createTestDocument(
  prisma: PrismaClient,
  tracker: TestFixtureIds,
  ownerId: string,
  title = "Test Doc"
) {
  const doc = await prisma.document.create({
    data: {
      title,
      ownerId,
    },
  });
  tracker.documentIds.push(doc.id);
  return doc;
}

export async function createTestAssetRef(
  prisma: PrismaClient,
  tracker: TestFixtureIds,
  documentId: string,
  overrides: { s3Key?: string; sha256?: string; sizeBytes?: number } = {}
) {
  const tag = randomUUID().slice(0, 8);
  const asset = await prisma.assetRef.create({
    data: {
      documentId,
      s3Key: overrides.s3Key ?? `editor/assets/${tag}.bin`,
      sha256: overrides.sha256 ?? tag.repeat(8),
      sizeBytes: overrides.sizeBytes ?? 1024,
    },
  });
  tracker.assetRefIds.push(asset.id);
  return asset;
}

export async function cleanupTrackedFixtures(
  prisma: PrismaClient,
  tracker: TestFixtureIds
) {
  if (tracker.assetRefIds.length > 0) {
    await prisma.assetRef.deleteMany({
      where: { id: { in: tracker.assetRefIds } },
    });
  }
  if (tracker.documentIds.length > 0) {
    await prisma.share.deleteMany({
      where: { documentId: { in: tracker.documentIds } },
    });
    await prisma.document.deleteMany({
      where: { id: { in: tracker.documentIds } },
    });
  }
  if (tracker.userIds.length > 0) {
    await prisma.share.deleteMany({
      where: { userId: { in: tracker.userIds } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: tracker.userIds } },
    });
  }

  tracker.assetRefIds.length = 0;
  tracker.documentIds.length = 0;
  tracker.userIds.length = 0;
}

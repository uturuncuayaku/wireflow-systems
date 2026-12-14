/**
 * @file src/tests/documents.db.test.ts
 * @description Vitest integration suite for PostgreSQL Document, Share, and AssetRef constraints.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { randomUUID } from "node:crypto";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import {
  createFixtureTracker,
  createTestAssetRef,
  createTestDocument,
  createTestUser,
} from "./helpers/db";
import {
  createWorkerPrismaClient,
  resetWorkerSchemaData,
} from "./helpers/worker-db";

describe("Wireflow PostgreSQL — Pre-Pushed Worker Schema Integration", () => {
  const tracker = createFixtureTracker();
  const { schemaName, prisma } = createWorkerPrismaClient(import.meta.url);

  afterEach(async () => {
    await resetWorkerSchemaData(prisma, schemaName);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("enforces unique (documentId, userId) share constraint and cascades on document delete", async () => {
    const owner = await createTestUser(prisma, tracker, { name: "Owner" });
    const collaborator = await createTestUser(prisma, tracker, { name: "Collaborator" });
    const doc = await createTestDocument(prisma, tracker, owner.id, "Isolated Spec");

    await prisma.share.create({
      data: { documentId: doc.id, userId: collaborator.id, permission: "editor" },
    });

    await expect(
      prisma.share.create({
        data: { documentId: doc.id, userId: collaborator.id, permission: "viewer" },
      })
    ).rejects.toThrow();

    await prisma.document.delete({ where: { id: doc.id } });
    const remainingShares = await prisma.share.findMany({ where: { documentId: doc.id } });
    expect(remainingShares).toHaveLength(0);
  });

  it("creates a document with a linked S3 AssetRef", async () => {
    const owner = await createTestUser(prisma, tracker);
    const doc = await createTestDocument(prisma, tracker, owner.id, "Spec Draft");
    const asset = await createTestAssetRef(prisma, tracker, doc.id, {
      sizeBytes: 4096,
    });

    const loaded = await prisma.document.findUnique({
      where: { id: doc.id },
      include: { assets: true, owner: true },
    });

    expect(loaded?.title).toBe("Spec Draft");
    expect(loaded?.owner.email).toBe(owner.email);
    expect(loaded?.assets).toHaveLength(1);
    expect(loaded?.assets[0].s3Key).toBe(asset.s3Key);
    expect(loaded?.assets[0].sizeBytes).toBe(4096);
  });

  it("rejects duplicate s3Key values at the database level", async () => {
    const owner = await createTestUser(prisma, tracker);
    const doc = await createTestDocument(prisma, tracker, owner.id);
    const sharedKey = `editor/shared-${randomUUID()}.png`;

    await createTestAssetRef(prisma, tracker, doc.id, { s3Key: sharedKey });

    await expect(
      createTestAssetRef(prisma, tracker, doc.id, { s3Key: sharedKey })
    ).rejects.toThrow();
  });
});

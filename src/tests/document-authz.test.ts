/**
 * @file src/tests/document-authz.test.ts
 * @description Vitest integration suite for document ownership, Share permissions, wireflow-admin override, and cascades.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { afterAll, afterEach, describe, expect, it } from "vitest";
import {
  authorizeDocumentAction,
  deleteDocumentWithAssets,
  updateDocumentTitle,
  type CallerSession,
} from "../lib/document-authz";
import {
  createWorkerPrismaClient,
  resetWorkerSchemaData,
} from "./helpers/worker-db";

describe("Document Ownership, Share Permissions & Keycloak RBAC (PostgreSQL)", () => {
  const { schemaName, prisma } = createWorkerPrismaClient(import.meta.url);

  afterEach(async () => {
    await resetWorkerSchemaData(prisma, schemaName);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function seedCollaborationFixture() {
    const alice = await prisma.user.create({
      data: { name: "Alice", email: "alice@wireflow.local", keycloakSub: "kc-alice" },
    });
    const bob = await prisma.user.create({
      data: { name: "Bob", email: "bob@wireflow.local", keycloakSub: "kc-bob" },
    });
    const charlie = await prisma.user.create({
      data: { name: "Charlie", email: "charlie@wireflow.local", keycloakSub: "kc-charlie" },
    });
    const diana = await prisma.user.create({
      data: { name: "Diana", email: "diana@wireflow.local", keycloakSub: "kc-diana" },
    });
    const admin = await prisma.user.create({
      data: { name: "Admin", email: "admin@wireflow.local", keycloakSub: "kc-admin" },
    });

    const doc = await prisma.document.create({
      data: {
        title: "Q4 Architecture Plan",
        ownerId: alice.id,
        assets: {
          create: {
            s3Key: "editor/q4-diagram.svg",
            sha256: "b".repeat(64),
            sizeBytes: 8192,
          },
        },
        shares: {
          create: [
            { userId: bob.id, permission: "EDITOR" },
            { userId: charlie.id, permission: "VIEWER" },
          ],
        },
      },
    });

    const sessions: Record<string, CallerSession> = {
      alice: { sub: "kc-alice", email: alice.email, roles: ["editor-user"] },
      bob: { sub: "kc-bob", email: bob.email, roles: ["editor-user"] },
      charlie: {
        sub: "kc-charlie",
        email: charlie.email,
        roles: ["editor-user"],
      },
      diana: { sub: "kc-diana", email: diana.email, roles: ["editor-user"] },
      admin: {
        sub: "kc-admin",
        email: admin.email,
        roles: ["editor-user", "wireflow-admin"],
      },
    };

    return { doc, sessions };
  }

  it("allows EDITOR share to read and edit, but blocks delete and re-share", async () => {
    const { doc, sessions } = await seedCollaborationFixture();

    const readDecision = await authorizeDocumentAction(
      prisma,
      sessions.bob,
      doc.id,
      "read"
    );
    expect(readDecision.ok).toBe(true);

    const editRes = await updateDocumentTitle(
      prisma,
      sessions.bob,
      doc.id,
      "Q4 Architecture Plan (Edited by Bob)"
    );
    expect(editRes.ok).toBe(true);
    if (editRes.ok) {
      expect(editRes.data.title).toBe("Q4 Architecture Plan (Edited by Bob)");
    }

    const deleteRes = await deleteDocumentWithAssets(
      prisma,
      sessions.bob,
      doc.id
    );
    expect(deleteRes.ok).toBe(false);
    if (!deleteRes.ok) {
      expect(deleteRes.status).toBe(403);
    }

    const shareDecision = await authorizeDocumentAction(
      prisma,
      sessions.bob,
      doc.id,
      "share"
    );
    expect(shareDecision.ok).toBe(false);
  });

  it("allows VIEWER share to read only and blocks title updates in PostgreSQL", async () => {
    const { doc, sessions } = await seedCollaborationFixture();

    const readDecision = await authorizeDocumentAction(
      prisma,
      sessions.charlie,
      doc.id,
      "read"
    );
    expect(readDecision.ok).toBe(true);

    const editRes = await updateDocumentTitle(
      prisma,
      sessions.charlie,
      doc.id,
      "Unauthorized Title Change"
    );
    expect(editRes.ok).toBe(false);
    if (!editRes.ok) {
      expect(editRes.status).toBe(403);
    }

    const unchanged = await prisma.document.findUnique({
      where: { id: doc.id },
    });
    expect(unchanged?.title).toBe("Q4 Architecture Plan");
  });

  it("blocks unshared users completely and lets owner or wireflow-admin delete with cascading AssetRefs", async () => {
    const { doc, sessions } = await seedCollaborationFixture();

    const outsiderRead = await authorizeDocumentAction(
      prisma,
      sessions.diana,
      doc.id,
      "read"
    );
    expect(outsiderRead.ok).toBe(false);
    if (!outsiderRead.ok) {
      expect(outsiderRead.status).toBe(403);
    }

    const adminDelete = await deleteDocumentWithAssets(
      prisma,
      sessions.admin,
      doc.id
    );
    expect(adminDelete.ok).toBe(true);

    const remainingDocs = await prisma.document.count({ where: { id: doc.id } });
    const remainingAssets = await prisma.assetRef.count({
      where: { documentId: doc.id },
    });
    expect(remainingDocs).toBe(0);
    expect(remainingAssets).toBe(0);
  });
});

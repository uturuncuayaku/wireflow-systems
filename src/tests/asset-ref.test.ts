/**
 * @file src/tests/asset-ref.test.ts
 * @description Vitest integration suite for AssetRef creation, SHA-256 verification, and RBAC.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { afterAll, afterEach, describe, expect, it } from "vitest";
import {
  computeSha256Hex,
  createDocumentAssetRef,
  verifyAssetIntegrityForCaller,
  type ObjectStoreReader,
} from "../lib/asset-ref-service";
import type { CallerSession } from "../lib/document-authz";
import {
  createWorkerPrismaClient,
  resetWorkerSchemaData,
} from "./helpers/worker-db";

function createMemoryObjectStore(
  entries: Record<string, Uint8Array>
): ObjectStoreReader {
  return {
    async getBytes(s3Key: string): Promise<Uint8Array | null> {
      return entries[s3Key] ?? null;
    },
  };
}

describe("S3 AssetRef Creation, SHA-256 Verification & Authorization (PostgreSQL)", () => {
  const { schemaName, prisma } = createWorkerPrismaClient(import.meta.url);

  afterEach(async () => {
    await resetWorkerSchemaData(prisma, schemaName);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function seedDocAndUsers() {
    const owner = await prisma.user.create({
      data: { name: "Owner", email: "owner@wireflow.local", keycloakSub: "kc-owner" },
    });
    const editor = await prisma.user.create({
      data: { name: "Editor", email: "editor@wireflow.local", keycloakSub: "kc-editor" },
    });
    const viewer = await prisma.user.create({
      data: { name: "Viewer", email: "viewer@wireflow.local", keycloakSub: "kc-viewer" },
    });
    const outsider = await prisma.user.create({
      data: { name: "Outsider", email: "outsider@wireflow.local", keycloakSub: "kc-outsider" },
    });

    const doc = await prisma.document.create({
      data: {
        title: "Diagram Spec",
        ownerId: owner.id,
        shares: {
          create: [
            { userId: editor.id, permission: "EDITOR" },
            { userId: viewer.id, permission: "VIEWER" },
          ],
        },
      },
    });

    const sessions: Record<string, CallerSession> = {
      owner: { sub: "kc-owner", email: owner.email, roles: ["editor-user"] },
      editor: { sub: "kc-editor", email: editor.email, roles: ["editor-user"] },
      viewer: { sub: "kc-viewer", email: viewer.email, roles: ["editor-user"] },
      outsider: {
        sub: "kc-outsider",
        email: outsider.email,
        roles: ["editor-user"],
      },
    };

    return { doc, sessions };
  }

  it("allows EDITOR to create AssetRef under document prefix and VIEWER to verify matching SHA-256", async () => {
    const { doc, sessions } = await seedDocAndUsers();
    const content = new TextEncoder().encode("wireflow-diagram-payload-v1");
    const digest = computeSha256Hex(content);
    const key = `editor/docs/${doc.id}/diagram.bin`;

    const store = createMemoryObjectStore({ [key]: content });

    const created = await createDocumentAssetRef(prisma, sessions.editor, {
      documentId: doc.id,
      s3Key: key,
      sha256: digest,
      sizeBytes: content.byteLength,
    });

    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.status).toBe(201);
    expect(created.data.s3Key).toBe(key);

    const verified = await verifyAssetIntegrityForCaller(
      prisma,
      store,
      sessions.viewer,
      created.data.id
    );
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(verified.data.verified).toBe(true);
      expect(verified.data.sha256).toBe(digest);
    }
  });

  it("blocks VIEWER and outsider from creating AssetRef, and blocks outsider from verifying", async () => {
    const { doc, sessions } = await seedDocAndUsers();
    const content = new TextEncoder().encode("secret-asset");
    const digest = computeSha256Hex(content);
    const key = `editor/docs/${doc.id}/secret.bin`;
    const store = createMemoryObjectStore({ [key]: content });

    const viewerCreate = await createDocumentAssetRef(prisma, sessions.viewer, {
      documentId: doc.id,
      s3Key: key,
      sha256: digest,
      sizeBytes: content.byteLength,
    });
    expect(viewerCreate.ok).toBe(false);
    if (!viewerCreate.ok) expect(viewerCreate.status).toBe(403);

    const unauthCreate = await createDocumentAssetRef(prisma, null, {
      documentId: doc.id,
      s3Key: key,
      sha256: digest,
      sizeBytes: content.byteLength,
    });
    expect(unauthCreate.ok).toBe(false);
    if (!unauthCreate.ok) expect(unauthCreate.status).toBe(401);

    const ownerCreate = await createDocumentAssetRef(prisma, sessions.owner, {
      documentId: doc.id,
      s3Key: key,
      sha256: digest,
      sizeBytes: content.byteLength,
    });
    expect(ownerCreate.ok).toBe(true);
    if (!ownerCreate.ok) return;

    const outsiderVerify = await verifyAssetIntegrityForCaller(
      prisma,
      store,
      sessions.outsider,
      ownerCreate.data.id
    );
    expect(outsiderVerify.ok).toBe(false);
    if (!outsiderVerify.ok) expect(outsiderVerify.status).toBe(403);
  });

  it("rejects mismatched SHA-256 digests and invalid s3Key prefixes", async () => {
    const { doc, sessions } = await seedDocAndUsers();
    const originalBytes = new TextEncoder().encode("original-bytes");
    const tamperedBytes = new TextEncoder().encode("tampered-bytes");
    const originalDigest = computeSha256Hex(originalBytes);
    const key = `editor/docs/${doc.id}/file.dat`;

    const badKeyRes = await createDocumentAssetRef(prisma, sessions.owner, {
      documentId: doc.id,
      s3Key: `editor/docs/other-doc-id/file.dat`,
      sha256: originalDigest,
      sizeBytes: originalBytes.byteLength,
    });
    expect(badKeyRes.ok).toBe(false);
    if (!badKeyRes.ok) expect(badKeyRes.status).toBe(400);

    const created = await createDocumentAssetRef(prisma, sessions.owner, {
      documentId: doc.id,
      s3Key: key,
      sha256: originalDigest,
      sizeBytes: originalBytes.byteLength,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const tamperedStore = createMemoryObjectStore({ [key]: tamperedBytes });
    const verifyRes = await verifyAssetIntegrityForCaller(
      prisma,
      tamperedStore,
      sessions.owner,
      created.data.id
    );

    expect(verifyRes.ok).toBe(false);
    if (!verifyRes.ok) {
      expect(verifyRes.status).toBe(422);
      expect(verifyRes.error).toContain("SHA-256");
    }
  });
});

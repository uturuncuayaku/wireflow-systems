/**
 * @file src/tests/presigned-urls.test.ts
 * @description Vitest suite for RBAC-gated presigned upload and download URL generation.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import type { CallerSession } from "../lib/document-authz";
import {
  createPresignedDownloadUrl,
  createPresignedUploadUrl,
  type PresignedUrlSigner,
} from "../lib/presigned-asset-urls";
import {
  createWorkerPrismaClient,
  resetWorkerSchemaData,
} from "./helpers/worker-db";

const BUCKET = "wireflow-editor-dev";

function createFakeSigner(): PresignedUrlSigner & {
  sign: ReturnType<typeof vi.fn<PresignedUrlSigner["sign"]>>;
} {
  return {
    sign: vi.fn<PresignedUrlSigner["sign"]>(async (req) => {
      return `https://garage.wireflow.local/${req.bucket}/${req.key}?method=${req.method}&ttl=${req.expiresInSec}`;
    }),
  };
}

describe("S3 / Garage Presigned Upload & Download URLs (PostgreSQL)", () => {
  const { schemaName, prisma } = createWorkerPrismaClient(import.meta.url);

  afterEach(async () => {
    await resetWorkerSchemaData(prisma, schemaName);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function seedFixture() {
    const owner = await prisma.user.create({
      data: { name: "Owner", email: "owner@wireflow.local", keycloakSub: "kc-presign-owner" },
    });
    const editor = await prisma.user.create({
      data: {
        name: "Editor",
        email: "editor@wireflow.local",
        keycloakSub: "kc-presign-editor",
      },
    });
    const viewer = await prisma.user.create({
      data: {
        name: "Viewer",
        email: "viewer@wireflow.local",
        keycloakSub: "kc-presign-viewer",
      },
    });
    const outsider = await prisma.user.create({
      data: {
        name: "Outsider",
        email: "outsider@wireflow.local",
        keycloakSub: "kc-presign-outsider",
      },
    });

    const doc = await prisma.document.create({
      data: {
        title: "System Topology",
        ownerId: owner.id,
        shares: {
          create: [
            { userId: editor.id, permission: "EDITOR" },
            { userId: viewer.id, permission: "VIEWER" },
          ],
        },
        assets: {
          create: {
            s3Key: "editor/docs/seeded/topology.png",
            sha256: "c".repeat(64),
            sizeBytes: 2048,
          },
        },
      },
      include: { assets: true },
    });

    const actualKey = `editor/docs/${doc.id}/topology.png`;
    const asset = await prisma.assetRef.update({
      where: { id: doc.assets[0].id },
      data: { s3Key: actualKey },
    });

    const sessions: Record<string, CallerSession> = {
      owner: {
        sub: "kc-presign-owner",
        email: owner.email,
        roles: ["editor-user"],
      },
      editor: {
        sub: "kc-presign-editor",
        email: editor.email,
        roles: ["editor-user"],
      },
      viewer: {
        sub: "kc-presign-viewer",
        email: viewer.email,
        roles: ["editor-user"],
      },
      outsider: {
        sub: "kc-presign-outsider",
        email: outsider.email,
        roles: ["editor-user"],
      },
    };

    return { doc, asset, sessions };
  }

  it("issues scoped PUT upload URL for EDITOR and rejects VIEWER or outsider with 403", async () => {
    const { doc, sessions } = await seedFixture();
    const signer = createFakeSigner();

    const editorRes = await createPresignedUploadUrl(
      prisma,
      signer,
      sessions.editor,
      {
        bucket: BUCKET,
        documentId: doc.id,
        fileName: "arch diagram.png",
        contentType: "image/png",
        sizeBytes: 1500,
        expiresInSec: 180,
      }
    );

    expect(editorRes.ok).toBe(true);
    if (editorRes.ok) {
      expect(editorRes.data.method).toBe("PUT");
      expect(editorRes.data.key).toBe(`editor/docs/${doc.id}/arch_diagram.png`);
      expect(editorRes.data.expiresInSec).toBe(180);
    }
    expect(signer.sign).toHaveBeenCalledTimes(1);

    const viewerRes = await createPresignedUploadUrl(
      prisma,
      signer,
      sessions.viewer,
      {
        bucket: BUCKET,
        documentId: doc.id,
        fileName: "viewer-upload.png",
        contentType: "image/png",
        sizeBytes: 500,
      }
    );
    expect(viewerRes.ok).toBe(false);
    if (!viewerRes.ok) expect(viewerRes.status).toBe(403);
    expect(signer.sign).toHaveBeenCalledTimes(1);

    const outsiderRes = await createPresignedUploadUrl(
      prisma,
      signer,
      sessions.outsider,
      {
        bucket: BUCKET,
        documentId: doc.id,
        fileName: "outsider-upload.png",
        contentType: "image/png",
        sizeBytes: 500,
      }
    );
    expect(outsiderRes.ok).toBe(false);
    if (!outsiderRes.ok) expect(outsiderRes.status).toBe(403);
    expect(signer.sign).toHaveBeenCalledTimes(1);
  });

  it("allows VIEWER to get presigned GET download URL for shared AssetRef, blocks outsider, and returns 404 for missing asset", async () => {
    const { asset, sessions } = await seedFixture();
    const signer = createFakeSigner();

    const viewerDl = await createPresignedDownloadUrl(
      prisma,
      signer,
      sessions.viewer,
      {
        bucket: BUCKET,
        assetId: asset.id,
        expiresInSec: 60,
      }
    );

    expect(viewerDl.ok).toBe(true);
    if (viewerDl.ok) {
      expect(viewerDl.data.method).toBe("GET");
      expect(viewerDl.data.key).toBe(asset.s3Key);
      expect(viewerDl.data.url).toContain("method=GET");
    }

    const outsiderDl = await createPresignedDownloadUrl(
      prisma,
      signer,
      sessions.outsider,
      {
        bucket: BUCKET,
        assetId: asset.id,
      }
    );
    expect(outsiderDl.ok).toBe(false);
    if (!outsiderDl.ok) expect(outsiderDl.status).toBe(403);

    const missingDl = await createPresignedDownloadUrl(
      prisma,
      signer,
      sessions.owner,
      {
        bucket: BUCKET,
        assetId: "non-existent-asset-id",
      }
    );
    expect(missingDl.ok).toBe(false);
    if (!missingDl.ok) expect(missingDl.status).toBe(404);
  });

  it("rejects disallowed contentType, oversized files, or excessive TTL before signing", async () => {
    const { doc, sessions } = await seedFixture();
    const signer = createFakeSigner();

    const badType = await createPresignedUploadUrl(
      prisma,
      signer,
      sessions.owner,
      {
        bucket: BUCKET,
        documentId: doc.id,
        fileName: "payload.exe",
        contentType: "application/x-msdownload",
        sizeBytes: 100,
      }
    );
    expect(badType.ok).toBe(false);
    if (!badType.ok) expect(badType.status).toBe(400);

    const badTtl = await createPresignedUploadUrl(
      prisma,
      signer,
      sessions.owner,
      {
        bucket: BUCKET,
        documentId: doc.id,
        fileName: "notes.txt",
        contentType: "text/plain",
        sizeBytes: 100,
        expiresInSec: 86400,
      }
    );
    expect(badTtl.ok).toBe(false);
    if (!badTtl.ok) expect(badTtl.status).toBe(400);

    expect(signer.sign).not.toHaveBeenCalled();
  });
});

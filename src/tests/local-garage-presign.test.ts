/**
 * @file src/tests/local-garage-presign.test.ts
 * @description Vitest suite for self-contained Docker Garage S3 HMAC presigned PUT/GET capability URLs.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { randomBytes } from "node:crypto";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import {
  createHmacPresignToken,
  createLocalGarageSigner,
  verifyHmacPresignToken,
} from "../lib/local-garage-presign";
import {
  createPresignedDownloadUrl,
  createPresignedUploadUrl,
} from "../lib/presigned-asset-urls";
import {
  createWorkerPrismaClient,
  resetWorkerSchemaData,
} from "./helpers/worker-db";

describe("Self-Contained Docker Garage S3 Presign Flow (No AWS)", () => {
  const { schemaName, prisma } = createWorkerPrismaClient(import.meta.url);
  const signingSecret = randomBytes(32);

  afterEach(async () => {
    await resetWorkerSchemaData(prisma, schemaName);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("mints verifiable PUT and GET URLs against local Wireflow storage routes", async () => {
    const now = 1_765_000_000;
    const signer = createLocalGarageSigner({
      publicBaseUrl: "https://wireflow.local",
      signingSecret,
      nowSec: () => now,
    });

    const owner = await prisma.user.create({
      data: { name: "Ops User", email: "ops@wireflow.local", keycloakSub: "kc-ops-1" },
    });
    const doc = await prisma.document.create({
      data: {
        title: "Compose Topology",
        ownerId: owner.id,
        assets: {
          create: {
            s3Key: "editor/docs/placeholder/net.png",
            sha256: "d".repeat(64),
            sizeBytes: 512,
          },
        },
      },
      include: { assets: true },
    });

    const validKey = `editor/docs/${doc.id}/net.png`;
    const asset = await prisma.assetRef.update({
      where: { id: doc.assets[0].id },
      data: { s3Key: validKey },
    });

    const session = {
      sub: "kc-ops-1",
      email: "ops@wireflow.local",
      roles: ["editor-user"],
    };

    const putRes = await createPresignedUploadUrl(prisma, signer, session, {
      bucket: "wireflow-editor",
      documentId: doc.id,
      fileName: "net.png",
      contentType: "image/png",
      sizeBytes: 512,
      expiresInSec: 120,
    });

    expect(putRes.ok).toBe(true);
    if (!putRes.ok) return;

    const putUrl = new URL(putRes.data.url);
    expect(putUrl.pathname).toBe("/api/storage/upload");
    const putToken = putUrl.searchParams.get("token")!;
    const verifiedPut = verifyHmacPresignToken(putToken, signingSecret, now);
    expect(verifiedPut).toEqual({
      method: "PUT",
      bucket: "wireflow-editor",
      key: validKey,
      contentType: "image/png",
      exp: now + 120,
    });

    const getRes = await createPresignedDownloadUrl(prisma, signer, session, {
      bucket: "wireflow-editor",
      assetId: asset.id,
      expiresInSec: 60,
    });

    expect(getRes.ok).toBe(true);
    if (!getRes.ok) return;

    const getUrl = new URL(getRes.data.url);
    expect(getUrl.pathname).toBe("/api/storage/download");
    const getToken = getUrl.searchParams.get("token")!;
    const verifiedGet = verifyHmacPresignToken(getToken, signingSecret, now);
    expect(verifiedGet?.method).toBe("GET");
    expect(verifiedGet?.key).toBe(validKey);

    expect(verifyHmacPresignToken(getToken, signingSecret, now + 61)).toBeNull();
  });

  it("rejects tampered HMAC presign tokens", () => {
    const token = createHmacPresignToken(
      {
        method: "GET",
        bucket: "wireflow-editor",
        key: "editor/docs/doc-1/file.txt",
        exp: 2_000_000_000,
      },
      signingSecret
    );

    const [payload, sig] = token.split(".");
    const flippedFirst = sig[0] === "A" ? "B" : "A";
    const tampered = `${payload}.${flippedFirst}${sig.slice(1)}`;

    expect(
      verifyHmacPresignToken(tampered, signingSecret, 1_800_000_000)
    ).toBeNull();
  });
});

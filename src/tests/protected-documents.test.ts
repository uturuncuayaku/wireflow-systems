/**
 * @file src/tests/protected-documents.test.ts
 * @description Vitest integration suite for protected document lookups matched by keycloakSub.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { afterAll, afterEach, describe, expect, it } from "vitest";
import {
  createWorkerPrismaClient,
  resetWorkerSchemaData,
} from "./helpers/worker-db";

type AuthContext = {
  sub: string;
  email: string;
  roles: string[];
};

async function getDocumentForUser(
  prisma: ReturnType<typeof createWorkerPrismaClient>["prisma"],
  auth: AuthContext | null,
  documentId: string
) {
  if (!auth) {
    return { status: 401 as const, body: { error: "Unauthorized" } };
  }

  const user = await prisma.user.findUnique({
    where: { keycloakSub: auth.sub },
  });

  if (!user) {
    return { status: 403 as const, body: { error: "Forbidden" } };
  }

  const doc = await prisma.document.findUnique({
    where: { id: documentId },
    include: { assets: true },
  });

  if (!doc) {
    return { status: 404 as const, body: { error: "Not found" } };
  }

  const isAdmin = auth.roles.includes("wireflow-admin");
  if (doc.ownerId !== user.id && !isAdmin) {
    return { status: 403 as const, body: { error: "Forbidden" } };
  }

  return { status: 200 as const, body: { document: doc } };
}

describe("Protected Document Routes + Keycloak Claims (PostgreSQL)", () => {
  const { schemaName, prisma } = createWorkerPrismaClient(import.meta.url);

  afterEach(async () => {
    await resetWorkerSchemaData(prisma, schemaName);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("returns 401 when unauthenticated", async () => {
    const res = await getDocumentForUser(prisma, null, "doc-1");
    expect(res.status).toBe(401);
  });

  it("allows the owning user matched via keycloakSub to read their document", async () => {
    const owner = await prisma.user.create({
      data: {
        name: "Alice",
        email: "alice@wireflow.local",
        keycloakSub: "kc-sub-alice-001",
      },
    });

    const doc = await prisma.document.create({
      data: {
        title: "Architecture Spec",
        ownerId: owner.id,
        assets: {
          create: {
            s3Key: "editor/spec-001.pdf",
            sha256: "a".repeat(64),
            sizeBytes: 2048,
          },
        },
      },
      include: { assets: true },
    });

    const res = await getDocumentForUser(
      prisma,
      {
        sub: "kc-sub-alice-001",
        email: "alice@wireflow.local",
        roles: ["editor-write"],
      },
      doc.id
    );

    expect(res.status).toBe(200);
    expect(res.body.document?.id).toBe(doc.id);
    expect(res.body.document?.assets).toHaveLength(1);
  });

  it("returns 403 when another user lacks ownership or admin role", async () => {
    const owner = await prisma.user.create({
      data: {
        name: "Alice",
        email: "alice@wireflow.local",
        keycloakSub: "kc-sub-alice-001",
      },
    });
    await prisma.user.create({
      data: {
        name: "Bob",
        email: "bob@wireflow.local",
        keycloakSub: "kc-sub-bob-002",
      },
    });

    const doc = await prisma.document.create({
      data: {
        title: "Private Draft",
        ownerId: owner.id,
      },
    });

    const res = await getDocumentForUser(
      prisma,
      {
        sub: "kc-sub-bob-002",
        email: "bob@wireflow.local",
        roles: ["editor-read"],
      },
      doc.id
    );

    expect(res.status).toBe(403);
  });

  it("allows wireflow-admin role to read another user's document", async () => {
    const owner = await prisma.user.create({
      data: {
        name: "Alice",
        email: "alice@wireflow.local",
        keycloakSub: "kc-sub-alice-001",
      },
    });
    await prisma.user.create({
      data: {
        name: "Admin",
        email: "admin@wireflow.local",
        keycloakSub: "kc-sub-admin-003",
      },
    });

    const doc = await prisma.document.create({
      data: { title: "Audit Target", ownerId: owner.id },
    });

    const res = await getDocumentForUser(
      prisma,
      {
        sub: "kc-sub-admin-003",
        email: "admin@wireflow.local",
        roles: ["wireflow-admin"],
      },
      doc.id
    );

    expect(res.status).toBe(200);
  });
});

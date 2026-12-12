/**
 * @file src/tests/keycloak-user-provisioning.test.ts
 * @description Vitest integration suite for idempotent keycloakSub linking and concurrent login races.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { afterAll, afterEach, describe, expect, it } from "vitest";
import { provisionOrLinkKeycloakUser } from "../lib/provision-keycloak-user";
import {
  createWorkerPrismaClient,
  resetWorkerSchemaData,
} from "./helpers/worker-db";

describe("Idempotent User Provisioning & keycloakSub Linking (PostgreSQL)", () => {
  const { schemaName, prisma } = createWorkerPrismaClient(import.meta.url);

  afterEach(async () => {
    await resetWorkerSchemaData(prisma, schemaName);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("creates a user on first login and returns the exact same record on repeat logins", async () => {
    const first = await provisionOrLinkKeycloakUser(prisma, {
      sub: "kc-sub-andres-001",
      name: "Andres Trujillo",
      email: "Andres@Wireflow.Local",
      emailVerified: true,
    });

    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.action).toBe("created");
    expect(first.user.email).toBe("andres@wireflow.local");
    expect(first.user.keycloakSub).toBe("kc-sub-andres-001");

    const second = await provisionOrLinkKeycloakUser(prisma, {
      sub: "kc-sub-andres-001",
      email: "andres@wireflow.local",
      emailVerified: true,
    });

    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.action).toBe("matched_sub");
    expect(second.user.id).toBe(first.user.id);

    const totalUsers = await prisma.user.count();
    expect(totalUsers).toBe(1);
  });

  it("links keycloakSub onto an existing verified user matched by email without duplicating", async () => {
    const existing = await prisma.user.create({
      data: {
        name: "Existing User",
        email: "existing@wireflow.local",
        keycloakSub: null,
      },
    });

    const linked = await provisionOrLinkKeycloakUser(prisma, {
      sub: "kc-sub-linked-999",
      email: "existing@wireflow.local",
      emailVerified: true,
    });

    expect(linked.ok).toBe(true);
    if (!linked.ok) return;
    expect(linked.action).toBe("linked_email");
    expect(linked.user.id).toBe(existing.id);
    expect(linked.user.keycloakSub).toBe("kc-sub-linked-999");

    const countAfterLink = await prisma.user.count();
    expect(countAfterLink).toBe(1);
  });

  it("does not auto-link an existing user when email_verified is false or missing", async () => {
    const existing = await prisma.user.create({
      data: {
        name: "Unverified Match",
        email: "unverified-match@wireflow.local",
        keycloakSub: null,
      },
    });

    const res = await provisionOrLinkKeycloakUser(prisma, {
      sub: "kc-sub-unverified",
      email: "unverified-match@wireflow.local",
      emailVerified: false,
    });

    const reloadedExisting = await prisma.user.findUnique({
      where: { id: existing.id },
    });
    expect(reloadedExisting?.keycloakSub).toBeNull();
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("EMAIL_CONFLICT");
    }
  });

  it("rejects linking when an existing user is already bound to a different keycloakSub", async () => {
    await prisma.user.create({
      data: {
        name: "Bound User",
        email: "bound@wireflow.local",
        keycloakSub: "kc-sub-original",
      },
    });

    const conflict = await provisionOrLinkKeycloakUser(prisma, {
      sub: "kc-sub-different",
      email: "bound@wireflow.local",
      emailVerified: true,
    });

    expect(conflict.ok).toBe(false);
    if (conflict.ok) return;
    expect(conflict.code).toBe("SUB_MISMATCH");

    const row = await prisma.user.findUnique({
      where: { email: "bound@wireflow.local" },
    });
    expect(row?.keycloakSub).toBe("kc-sub-original");
  });

  it("handles concurrent first-login provisioning for the same keycloakSub idempotently", async () => {
    const [r1, r2] = await Promise.all([
      provisionOrLinkKeycloakUser(prisma, {
        sub: "kc-sub-concurrent",
        email: "concurrent@wireflow.local",
        emailVerified: true,
      }),
      provisionOrLinkKeycloakUser(prisma, {
        sub: "kc-sub-concurrent",
        email: "concurrent@wireflow.local",
        emailVerified: true,
      }),
    ]);

    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    if (!r1.ok || !r2.ok) return;
    expect(r1.user.id).toBe(r2.user.id);

    const count = await prisma.user.count({
      where: { keycloakSub: "kc-sub-concurrent" },
    });
    expect(count).toBe(1);
  });
});

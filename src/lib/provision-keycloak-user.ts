/**
 * @file src/lib/provision-keycloak-user.ts
 * @description Idempotent Keycloak User provisioning and email_verified-gated keycloakSub linking.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import type { PrismaClient, User } from "@prisma/client";

export interface VerifiedKeycloakIdentity {
  sub: string;
  name?: string;
  email?: string;
  emailVerified?: boolean;
}

export type ProvisionResult =
  | {
      ok: true;
      user: User;
      action: "matched_sub" | "linked_email" | "created";
    }
  | {
      ok: false;
      code: "MISSING_SUB" | "EMAIL_CONFLICT" | "SUB_MISMATCH";
      message: string;
    };

function isPrismaUniqueError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "P2002"
  );
}

export async function provisionOrLinkKeycloakUser(
  prisma: PrismaClient,
  identity: VerifiedKeycloakIdentity
): Promise<ProvisionResult> {
  const sub = identity.sub.trim();
  if (!sub) {
    return {
      ok: false,
      code: "MISSING_SUB",
      message: "Verified token missing subject (sub) claim",
    };
  }

  const normalizedEmail = identity.email?.trim().toLowerCase() || undefined;
  const emailVerified = identity.emailVerified === true;

  // 1. Primary lookup: already linked by keycloakSub
  const existingBySub = await prisma.user.findUnique({
    where: { keycloakSub: sub },
  });

  if (existingBySub) {
    if (
      normalizedEmail &&
      emailVerified &&
      existingBySub.email !== normalizedEmail
    ) {
      const emailOwner = await prisma.user.findUnique({
        where: { email: normalizedEmail },
      });
      if (emailOwner && emailOwner.id !== existingBySub.id) {
        return {
          ok: false,
          code: "EMAIL_CONFLICT",
          message: "Email already belongs to another user record",
        };
      }
      const updated = await prisma.user.update({
        where: { id: existingBySub.id },
        data: { email: normalizedEmail },
      });
      return { ok: true, user: updated, action: "matched_sub" };
    }

    return { ok: true, user: existingBySub, action: "matched_sub" };
  }

  // 2. Secondary lookup: reject unverified matches and atomically link verified matches
  if (normalizedEmail) {
    const existingByEmail = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (existingByEmail) {
      if (!emailVerified) {
        return {
          ok: false,
          code: "EMAIL_CONFLICT",
          message: "Email already exists without verified ownership",
        };
      }
      if (existingByEmail.keycloakSub && existingByEmail.keycloakSub !== sub) {
        return {
          ok: false,
          code: "SUB_MISMATCH",
          message: "Existing user already linked to a different keycloakSub",
        };
      }

      // Atomic null-slot guard inside the SQL UPDATE prevents concurrent link overwrites.
      const linkResult = await prisma.user.updateMany({
        where: { id: existingByEmail.id, keycloakSub: null },
        data: { keycloakSub: sub },
      });
      const accountAfterLinking = await prisma.user.findUniqueOrThrow({
        where: { id: existingByEmail.id },
      });
      if (accountAfterLinking.keycloakSub !== sub) {
        return {
          ok: false,
          code: "SUB_MISMATCH",
          message: "Account was concurrently linked to another keycloakSub",
        };
      }
      return {
        ok: true,
        user: accountAfterLinking,
        action: linkResult.count === 1 ? "linked_email" : "matched_sub",
      };
    }
  }

  // 3. Create new user; only persist real email when verified to prevent squatting
  const fallbackEmail =
    normalizedEmail && emailVerified
      ? normalizedEmail
      : `${sub}@keycloak.wireflow.local`;
  const displayName = identity.name?.trim() || fallbackEmail.split("@")[0];
  try {
    const created = await prisma.user.create({
      data: {
        name: displayName,
        email: fallbackEmail,
        keycloakSub: sub,
      },
    });
    return { ok: true, user: created, action: "created" };
  } catch (err) {
    if (isPrismaUniqueError(err)) {
      const racedBySub = await prisma.user.findUnique({
        where: { keycloakSub: sub },
      });
      if (racedBySub) {
        return { ok: true, user: racedBySub, action: "matched_sub" };
      }
      return {
        ok: false,
        code: "EMAIL_CONFLICT",
        message: "Email already exists without verified ownership",
      };
    }
    throw err;
  }
}

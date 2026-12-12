/**
 * @file src/lib/document-authz.ts
 * @description Centralized document authorization policy enforcing OWNER, wireflow-admin, EDITOR, and VIEWER RBAC.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import type { PrismaClient } from "@prisma/client";

export type SharePermission = "VIEWER" | "EDITOR";

export interface CallerSession {
  sub: string;
  email: string;
  roles: string[];
}

export type AuthzAction = "read" | "edit" | "delete" | "share";

export type AuthzResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: 401 | 403 | 404; error: string };

const ADMIN_ROLE = "wireflow-admin";

export async function authorizeDocumentAction(
  prisma: PrismaClient,
  session: CallerSession | null,
  documentId: string,
  action: AuthzAction
): Promise<
  AuthzResult<{
    userId: string;
    documentId: string;
    effectiveRole: "OWNER" | "ADMIN" | SharePermission;
  }>
> {
  if (!session?.sub) {
    return { ok: false, status: 401, error: "Authentication required" };
  }

  const user = await prisma.user.findUnique({
    where: { keycloakSub: session.sub },
  });

  if (!user) {
    return { ok: false, status: 403, error: "Provisioned user not found" };
  }

  const doc = await prisma.document.findUnique({
    where: { id: documentId },
    include: {
      shares: {
        where: { userId: user.id },
        take: 1,
      },
    },
  });

  if (!doc) {
    return { ok: false, status: 404, error: "Document not found" };
  }

  const isOwner = doc.ownerId === user.id;
  const isAdmin = session.roles.includes(ADMIN_ROLE);
  const share = doc.shares[0];

  if (isOwner) {
    return {
      ok: true,
      data: { userId: user.id, documentId: doc.id, effectiveRole: "OWNER" },
    };
  }

  if (isAdmin) {
    return {
      ok: true,
      data: { userId: user.id, documentId: doc.id, effectiveRole: "ADMIN" },
    };
  }

  if (!share) {
    return { ok: false, status: 403, error: "Access denied" };
  }

  const normalizedPerm = share.permission.toUpperCase() as SharePermission;

  if (action === "read") {
    return {
      ok: true,
      data: {
        userId: user.id,
        documentId: doc.id,
        effectiveRole: normalizedPerm,
      },
    };
  }

  if (action === "edit" && normalizedPerm === "EDITOR") {
    return {
      ok: true,
      data: { userId: user.id, documentId: doc.id, effectiveRole: "EDITOR" },
    };
  }

  return {
    ok: false,
    status: 403,
    error: `Insufficient permission for action: ${action}`,
  };
}

export async function updateDocumentTitle(
  prisma: PrismaClient,
  session: CallerSession | null,
  documentId: string,
  newTitle: string
) {
  const decision = await authorizeDocumentAction(
    prisma,
    session,
    documentId,
    "edit"
  );
  if (!decision.ok) {
    return decision;
  }

  const updated = await prisma.document.update({
    where: { id: documentId },
    data: { title: newTitle },
  });

  return { ok: true as const, data: updated };
}

export async function deleteDocumentWithAssets(
  prisma: PrismaClient,
  session: CallerSession | null,
  documentId: string
) {
  const decision = await authorizeDocumentAction(
    prisma,
    session,
    documentId,
    "delete"
  );
  if (!decision.ok) {
    return decision;
  }

  await prisma.document.delete({
    where: { id: documentId },
  });

  return { ok: true as const, data: { deletedId: documentId } };
}

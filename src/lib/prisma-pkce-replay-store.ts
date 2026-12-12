/**
 * @file src/lib/prisma-pkce-replay-store.ts
 * @description PostgreSQL-backed one-time PKCE replay store using ConsumedPkceAttempt unique keyHash.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import type { ReplayStore } from "./pkce-callback";

function hashReplayKey(rawKey: string): string {
  return createHash("sha256").update(rawKey).digest("hex");
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "P2002"
  );
}

export function createPrismaPkceReplayStore(
  prisma: PrismaClient,
  options: { now?: () => Date } = {}
): ReplayStore {
  const getNow = options.now ?? (() => new Date());

  return {
    async consumeIfFresh(key: string, ttlSeconds: number): Promise<boolean> {
      const now = getNow();
      const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);
      const keyHash = hashReplayKey(key);

      await prisma.consumedPkceAttempt.deleteMany({
        where: {
          expiresAt: { lte: now },
        },
      });

      try {
        await prisma.consumedPkceAttempt.create({
          data: {
            keyHash,
            expiresAt,
          },
        });
        return true;
      } catch (err) {
        if (isUniqueConstraintError(err)) {
          return false;
        }
        throw err;
      }
    },
  };
}

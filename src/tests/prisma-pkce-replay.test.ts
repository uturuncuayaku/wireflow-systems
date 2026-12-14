/**
 * @file src/tests/prisma-pkce-replay.test.ts
 * @description Vitest integration suite for PostgreSQL PKCE replay blocking, TTL pruning, and concurrent races.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { randomBytes } from "node:crypto";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import {
  createPkceCallbackHandler,
  deriveS256Challenge,
  sealPkceCookieValue,
} from "../lib/pkce-callback";
import { createPrismaPkceReplayStore } from "../lib/prisma-pkce-replay-store";
import { SESSION_COOKIE_NAME } from "../lib/session-cookie";
import {
  createWorkerPrismaClient,
  resetWorkerSchemaData,
} from "./helpers/worker-db";

describe("PostgreSQL / Prisma PKCE Replay Guard (Worker Isolated)", () => {
  const { schemaName, prisma } = createWorkerPrismaClient(import.meta.url);
  const secretKey = randomBytes(32);

  afterEach(async () => {
    await resetWorkerSchemaData(prisma, schemaName);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("persists consumed PKCE attempt in PostgreSQL and blocks replay", async () => {
    let currentTime = new Date("2026-12-11T12:00:00.000Z");
    const replayStore = createPrismaPkceReplayStore(prisma, {
      now: () => currentTime,
    });
    const handleCallback = createPkceCallbackHandler({
      secretKey,
      secureCookie: true,
      ttlSeconds: 300,
      replayStore,
    });

    const verifier = randomBytes(32).toString("base64url");
    const challenge = deriveS256Challenge(verifier);
    const pkceCookie = await sealPkceCookieValue(
      { state: "pg-state-1", codeVerifier: verifier },
      secretKey
    );

    const firstRes = await handleCallback({
      queryState: "pg-state-1",
      queryCode: "pg-code-1",
      rawPkceCookie: pkceCookie,
      expectedCodeChallenge: challenge,
      tokenExchangeResult: {
        sub: "kc-sub-pg",
        email: "pg@wireflow.local",
        roles: ["editor-write"],
      },
    });
    expect(firstRes.status).toBe(200);
    expect(
      firstRes.headers.getSetCookie().some((h) => h.startsWith(`${SESSION_COOKIE_NAME}=`))
    ).toBe(true);

    const replayRes = await handleCallback({
      queryState: "pg-state-1",
      queryCode: "pg-code-1",
      rawPkceCookie: pkceCookie,
      expectedCodeChallenge: challenge,
    });
    expect(replayRes.status).toBe(401);

    currentTime = new Date(currentTime.getTime() + 301_000);
    const afterExpiryRes = await handleCallback({
      queryState: "pg-state-1",
      queryCode: "pg-code-1",
      rawPkceCookie: pkceCookie,
      expectedCodeChallenge: challenge,
    });
    expect(afterExpiryRes.status).toBe(200);
  });

  it("allows only one winner when identical PKCE callbacks race concurrently", async () => {
    const replayStore = createPrismaPkceReplayStore(prisma);
    const handleCallback = createPkceCallbackHandler({
      secretKey,
      secureCookie: true,
      ttlSeconds: 300,
      replayStore,
    });

    const verifier = randomBytes(32).toString("base64url");
    const challenge = deriveS256Challenge(verifier);
    const pkceCookie = await sealPkceCookieValue(
      { state: "pg-race-state", codeVerifier: verifier },
      secretKey
    );

    const [resA, resB] = await Promise.all([
      handleCallback({
        queryState: "pg-race-state",
        queryCode: "pg-race-code",
        rawPkceCookie: pkceCookie,
        expectedCodeChallenge: challenge,
      }),
      handleCallback({
        queryState: "pg-race-state",
        queryCode: "pg-race-code",
        rawPkceCookie: pkceCookie,
        expectedCodeChallenge: challenge,
      }),
    ]);

    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual([200, 401]);
  });
});

/**
 * @file src/tests/pkce-callback.test.ts
 * @description Vitest suite for PKCE state/challenge validation, replay blocking, and error cookie cleanup.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createPkceCallbackHandler,
  deriveS256Challenge,
  sealPkceCookieValue,
  type ReplayStore,
} from "../lib/pkce-callback";
import {
  parseSetCookieAttributes,
  PKCE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
} from "../lib/session-cookie";

function createInMemoryReplayStore(): ReplayStore {
  const seen = new Set<string>();
  return {
    async consumeIfFresh(key: string): Promise<boolean> {
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    },
  };
}

describe("OAuth PKCE Callback Validation, Replay & Error Cleanup", () => {
  const secretKey = randomBytes(32);

  function makeHandler() {
    return createPkceCallbackHandler({
      secretKey,
      secureCookie: true,
      ttlSeconds: 900,
      replayStore: createInMemoryReplayStore(),
    });
  }

  it("rejects mismatched state and clears the stale PKCE cookie without setting a session cookie", async () => {
    const handleCallback = makeHandler();
    const verifier = randomBytes(32).toString("base64url");
    const pkceCookie = await sealPkceCookieValue(
      { state: "expected-state-123", codeVerifier: verifier },
      secretKey
    );

    const res = await handleCallback({
      queryState: "forged-or-wrong-state",
      queryCode: "auth-code-xyz",
      rawPkceCookie: pkceCookie,
      expectedCodeChallenge: deriveS256Challenge(verifier),
    });

    expect(res.status).toBe(400);

    const setCookies = res.headers.getSetCookie();
    expect(setCookies).toHaveLength(1);

    const parsed = parseSetCookieAttributes(setCookies[0]);
    expect(parsed.name).toBe(PKCE_COOKIE_NAME);
    expect(parsed.value).toBe("");
    expect(parsed["max-age"]).toBe("0");
    expect(parsed.secure).toBe(true);
    expect(parsed.path).toBe("/");
    expect(parsed.domain).toBeUndefined();

    const sessionHeader = setCookies.find((h) =>
      h.startsWith(`${SESSION_COOKIE_NAME}=`)
    );
    expect(sessionHeader).toBeUndefined();
  });

  it("rejects when PKCE code_verifier fails S256 challenge check and clears PKCE cookie", async () => {
    const handleCallback = makeHandler();
    const verifier = randomBytes(32).toString("base64url");
    const pkceCookie = await sealPkceCookieValue(
      { state: "state-abc", codeVerifier: verifier },
      secretKey
    );

    const res = await handleCallback({
      queryState: "state-abc",
      queryCode: "auth-code-xyz",
      rawPkceCookie: pkceCookie,
      expectedCodeChallenge: deriveS256Challenge("different-verifier"),
    });

    expect(res.status).toBe(400);

    const setCookies = res.headers.getSetCookie().map(parseSetCookieAttributes);
    const pkceCleared = setCookies.find((c) => c.name === PKCE_COOKIE_NAME);
    expect(pkceCleared?.value).toBe("");
    expect(pkceCleared?.["max-age"]).toBe("0");
  });

  it("allows the first valid callback and blocks replaying the same PKCE state/verifier", async () => {
    const handleCallback = makeHandler();
    const verifier = randomBytes(32).toString("base64url");
    const challenge = deriveS256Challenge(verifier);
    const pkceCookie = await sealPkceCookieValue(
      { state: "unique-state-789", codeVerifier: verifier },
      secretKey
    );

    const firstRes = await handleCallback({
      queryState: "unique-state-789",
      queryCode: "one-time-auth-code",
      rawPkceCookie: pkceCookie,
      expectedCodeChallenge: challenge,
      tokenExchangeResult: {
        sub: "kc-sub-andres",
        email: "andres@wireflow.local",
        roles: ["editor-write"],
      },
    });

    expect(firstRes.status).toBe(200);
    const firstCookies = firstRes.headers
      .getSetCookie()
      .map(parseSetCookieAttributes);
    expect(
      firstCookies.some(
        (c) => c.name === SESSION_COOKIE_NAME && Boolean(c.value)
      )
    ).toBe(true);
    expect(
      firstCookies.some((c) => c.name === PKCE_COOKIE_NAME && c.value === "")
    ).toBe(true);

    const replayRes = await handleCallback({
      queryState: "unique-state-789",
      queryCode: "one-time-auth-code",
      rawPkceCookie: pkceCookie,
      expectedCodeChallenge: challenge,
      tokenExchangeResult: {
        sub: "kc-sub-andres",
        email: "andres@wireflow.local",
        roles: ["editor-write"],
      },
    });

    expect(replayRes.status).toBe(401);
    const replayCookies = replayRes.headers
      .getSetCookie()
      .map(parseSetCookieAttributes);
    expect(
      replayCookies.some(
        (c) => c.name === PKCE_COOKIE_NAME && c["max-age"] === "0"
      )
    ).toBe(true);
    expect(
      replayCookies.some((c) => c.name === SESSION_COOKIE_NAME)
    ).toBe(false);
  });
});

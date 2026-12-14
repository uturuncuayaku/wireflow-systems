/**
 * @file src/tests/keycloak-token-exchange.test.ts
 * @description Vitest suite for Keycloak token-endpoint errors, network failures, and AbortController timeouts.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sealPkceCookieValue, type ReplayStore } from "../lib/pkce-callback";
import { createFullPkceCallbackHandler } from "../lib/pkce-token-callback";
import {
  parseSetCookieAttributes,
  PKCE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
} from "../lib/session-cookie";

const TOKEN_ENDPOINT =
  "http://localhost:8080/realms/wireflow/protocol/openid-connect/token";

function freshReplayStore(): ReplayStore {
  const seen = new Set<string>();
  return {
    async consumeIfFresh(key: string) {
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    },
  };
}

describe("Keycloak Token Endpoint Failures, Timeouts & Error Mapping", () => {
  const secretKey = randomBytes(32);

  afterEach(() => {
    vi.useRealTimers();
  });

  async function makePkceCookie(state = "state-1", verifier = "verifier-1") {
    return sealPkceCookieValue({ state, codeVerifier: verifier }, secretKey);
  }

  it("sends code_verifier and grant_type=authorization_code and maps 400 invalid_grant cleanly", async () => {
    const pkceCookie = await makePkceCookie("state-1", "raw-verifier-xyz");
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: "invalid_grant",
          error_description: "Code is expired or already used",
        }),
        {
          status: 400,
          headers: { "Content-Type": "application/json" },
        }
      )
    );

    const handleCallback = createFullPkceCallbackHandler({
      secretKey,
      secureCookie: true,
      ttlSeconds: 900,
      replayStore: freshReplayStore(),
      tokenExchange: {
        tokenEndpoint: TOKEN_ENDPOINT,
        clientId: "wireflow-editor-web",
        redirectUri: "https://wireflow.local/api/auth/callback",
        fetchImpl: mockFetch,
      },
      resolveIdentityFromTokens: async () => ({
        sub: "kc-sub-1",
        email: "user@wireflow.local",
        roles: ["viewer"],
      }),
    });

    const res = await handleCallback({
      queryState: "state-1",
      queryCode: "expired-code",
      rawPkceCookie: pkceCookie,
    });

    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("invalid_grant");

    const sentBody = new URLSearchParams(
      String(mockFetch.mock.calls[0]?.[1]?.body ?? "")
    );
    expect(sentBody.get("grant_type")).toBe("authorization_code");
    expect(sentBody.get("code_verifier")).toBe("raw-verifier-xyz");

    const cookies = res.headers.getSetCookie().map(parseSetCookieAttributes);
    expect(cookies.some((c) => c.name === PKCE_COOKIE_NAME && c["max-age"] === "0")).toBe(true);
    expect(cookies.some((c) => c.name === SESSION_COOKIE_NAME)).toBe(false);
  });

  it("returns 504 on token-endpoint timeout and aborts the fetch signal", async () => {
    const pkceCookie = await makePkceCookie("state-timeout", "verifier-timeout");
    vi.useFakeTimers();

    let signalFetchStarted!: () => void;
    const fetchStarted = new Promise<void>((resolve) => {
      signalFetchStarted = resolve;
    });

    const hangingFetch = vi.fn<typeof fetch>(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          signalFetchStarted();
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("The operation was aborted", "AbortError"));
          });
        })
    );

    const handleCallback = createFullPkceCallbackHandler({
      secretKey,
      secureCookie: true,
      ttlSeconds: 900,
      replayStore: freshReplayStore(),
      tokenExchange: {
        tokenEndpoint: TOKEN_ENDPOINT,
        clientId: "wireflow-editor-web",
        redirectUri: "https://wireflow.local/api/auth/callback",
        timeoutMs: 250,
        fetchImpl: hangingFetch,
      },
      resolveIdentityFromTokens: async () => ({
        sub: "kc-sub-1",
        email: "user@wireflow.local",
        roles: ["viewer"],
      }),
    });

    const pendingRes = handleCallback({
      queryState: "state-timeout",
      queryCode: "slow-code",
      rawPkceCookie: pkceCookie,
    });

    await fetchStarted;
    await vi.advanceTimersByTimeAsync(250);
    const res = await pendingRes;

    expect(res.status).toBe(504);
    expect(hangingFetch).toHaveBeenCalledTimes(1);
    const signal = hangingFetch.mock.calls[0]?.[1]?.signal;
    expect(signal?.aborted).toBe(true);

    const cookies = res.headers.getSetCookie().map(parseSetCookieAttributes);
    expect(cookies.some((c) => c.name === PKCE_COOKIE_NAME && c["max-age"] === "0")).toBe(true);
    expect(cookies.some((c) => c.name === SESSION_COOKIE_NAME)).toBe(false);
  });

  it("returns 502 on Keycloak 503 outage or network failure", async () => {
    const pkceCookie = await makePkceCookie("state-503", "verifier-503");
    const downFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response("Service Unavailable", { status: 503 })
      )
      .mockRejectedValueOnce(new TypeError("fetch failed"));

    const handleCallback = createFullPkceCallbackHandler({
      secretKey,
      secureCookie: true,
      ttlSeconds: 900,
      replayStore: freshReplayStore(),
      tokenExchange: {
        tokenEndpoint: TOKEN_ENDPOINT,
        clientId: "wireflow-editor-web",
        redirectUri: "https://wireflow.local/api/auth/callback",
        fetchImpl: downFetch,
      },
      resolveIdentityFromTokens: async () => ({
        sub: "kc-sub-1",
        email: "user@wireflow.local",
        roles: ["viewer"],
      }),
    });

    const res503 = await handleCallback({
      queryState: "state-503",
      queryCode: "code-1",
      rawPkceCookie: pkceCookie,
    });
    expect(res503.status).toBe(502);

    const pkceCookie2 = await makePkceCookie("state-net", "verifier-net");
    const resNet = await handleCallback({
      queryState: "state-net",
      queryCode: "code-2",
      rawPkceCookie: pkceCookie2,
    });
    expect(resNet.status).toBe(502);
  });
});

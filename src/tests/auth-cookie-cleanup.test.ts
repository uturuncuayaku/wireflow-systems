/**
 * @file src/tests/auth-cookie-cleanup.test.ts
 * @description Vitest suite verifying dual Set-Cookie headers on OAuth callback and logout cookie clearing.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createAuthLifecycleHandlers } from "../app/api/auth/handlers";
import {
  buildExpiredHostCookieHeader,
  parseSetCookieAttributes,
  PKCE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  unsealSessionToken,
} from "../lib/session-cookie";

describe("OAuth Callback PKCE Cleanup & Logout Session Clearing", () => {
  const secretKey = randomBytes(32);
  const { handleOAuthCallback, handleLogout } = createAuthLifecycleHandlers({
    secretKey,
    secureCookie: true,
    ttlSeconds: 900,
  });

  it("sets __Host- session cookie and clears __Host- PKCE cookie in the same callback response", async () => {
    const res = await handleOAuthCallback({
      sub: "kc-sub-andres",
      email: "andres@wireflow.local",
      roles: ["editor-write"],
    });

    expect(res.status).toBe(200);

    const setCookies = res.headers.getSetCookie();
    expect(setCookies).toHaveLength(2);

    const parsedCookies = setCookies.map(parseSetCookieAttributes);
    const sessionCookie = parsedCookies.find(
      (c) => c.name === SESSION_COOKIE_NAME
    );
    const pkceCookie = parsedCookies.find((c) => c.name === PKCE_COOKIE_NAME);

    expect(sessionCookie).toBeDefined();
    expect(sessionCookie?.secure).toBe(true);
    expect(sessionCookie?.httponly).toBe(true);
    expect(sessionCookie?.path).toBe("/");
    expect(sessionCookie?.domain).toBeUndefined();
    expect(sessionCookie?.["max-age"]).toBe("900");

    const unsealed = await unsealSessionToken(
      String(sessionCookie!.value),
      secretKey
    );
    expect(unsealed.sub).toBe("kc-sub-andres");

    expect(pkceCookie).toBeDefined();
    expect(pkceCookie?.value).toBe("");
    expect(pkceCookie?.["max-age"]).toBe("0");
    expect(pkceCookie?.expires).toBe("Thu, 01 Jan 1970 00:00:00 GMT");
    expect(pkceCookie?.secure).toBe(true);
    expect(pkceCookie?.httponly).toBe(true);
    expect(pkceCookie?.path).toBe("/");
    expect(pkceCookie?.domain).toBeUndefined();
  });

  it("clears the __Host- session cookie on logout with matching host-only attributes", async () => {
    const res = await handleLogout();
    expect(res.status).toBe(200);

    const setCookies = res.headers.getSetCookie();
    expect(setCookies).toHaveLength(1);

    const cleared = parseSetCookieAttributes(setCookies[0]);
    expect(cleared.name).toBe(SESSION_COOKIE_NAME);
    expect(cleared.value).toBe("");
    expect(cleared["max-age"]).toBe("0");
    expect(cleared.expires).toBe("Thu, 01 Jan 1970 00:00:00 GMT");
    expect(cleared.secure).toBe(true);
    expect(cleared.httponly).toBe(true);
    expect(cleared.path).toBe("/");
    expect(cleared.domain).toBeUndefined();
  });

  it("rejects non-__Host- cookie names in buildExpiredHostCookieHeader", () => {
    expect(() =>
      buildExpiredHostCookieHeader("plain_cookie", { secure: true })
    ).toThrow(/__Host-/);
  });
});

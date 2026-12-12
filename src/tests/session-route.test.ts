/**
 * @file src/tests/session-route.test.ts
 * @description Vitest integration suite for the Next.js App Router session GET/POST route handlers.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  parseSetCookieAttributes,
  SESSION_COOKIE_NAME,
} from "../lib/session-cookie";
import { createSessionRouteHandlers } from "../lib/session-route";

describe("Next.js App Router Session Cookie Route Handler", () => {
  const secretKey = randomBytes(32);
  const { GET, POST } = createSessionRouteHandlers({
    secretKey,
    secureCookie: true,
    ttlSeconds: 900,
  });

  it("mints an encrypted __Host- cookie on POST and reads it back on GET", async () => {
    const postReq = new Request("https://wireflow.local/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sub: "kc-sub-andres",
        email: "andres@wireflow.local",
        roles: ["ajaia-editor", "wireflow-admin"],
      }),
    });

    const postRes = await POST(postReq);
    expect(postRes.status).toBe(200);

    const setCookieHeader = postRes.headers.get("set-cookie");
    expect(setCookieHeader).toBeTruthy();

    const attrs = parseSetCookieAttributes(setCookieHeader!);
    expect(attrs.name).toBe(SESSION_COOKIE_NAME);
    expect(attrs.secure).toBe(true);
    expect(attrs.httponly).toBe(true);
    expect(attrs.path).toBe("/");
    expect(attrs.domain).toBeUndefined();

    const cookiePair = `${attrs.name}=${attrs.value}`;
    const getReq = new Request("https://wireflow.local/api/auth/session", {
      method: "GET",
      headers: {
        Cookie: cookiePair,
      },
    });

    const getRes = await GET(getReq);
    expect(getRes.status).toBe(200);

    const payload = (await getRes.json()) as {
      authenticated: boolean;
      user: { sub: string; email: string; roles: string[] };
    };

    expect(payload.authenticated).toBe(true);
    expect(payload.user.sub).toBe("kc-sub-andres");
    expect(payload.user.email).toBe("andres@wireflow.local");
    expect(payload.user.roles).toEqual(["ajaia-editor", "wireflow-admin"]);
  });

  it("returns 401 when session cookie is missing or tampered", async () => {
    const missingRes = await GET(
      new Request("https://wireflow.local/api/auth/session", { method: "GET" })
    );
    expect(missingRes.status).toBe(401);

    const tamperedRes = await GET(
      new Request("https://wireflow.local/api/auth/session", {
        method: "GET",
        headers: {
          Cookie: `${SESSION_COOKIE_NAME}=invalid.jwe.payload`,
        },
      })
    );
    expect(tamperedRes.status).toBe(401);
  });
});

/**
 * @file src/tests/integrated-oauth-callback.test.ts
 * @description End-to-end Vitest integration suite for integrated OAuth callback: PKCE, PostgreSQL replay blocking, nonce binding, client-scoped roles, User provisioning, and __Host- cookies.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills ts-file-headers, typescript-effectiveness, wireflow-systems-architecture
 * @date 2026-12-12
 */

import { randomBytes } from "node:crypto";
import { generateKeyPair, SignJWT } from "jose";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createIntegratedOAuthCallbackHandler } from "../lib/integrated-oauth-callback";
import { sealPkceCookieValue } from "../lib/pkce-callback";
import { createPrismaPkceReplayStore } from "../lib/prisma-pkce-replay-store";
import {
  parseSetCookieAttributes,
  PKCE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  unsealSessionToken,
} from "../lib/session-cookie";
import {
  createWorkerPrismaClient,
  resetWorkerSchemaData,
} from "./helpers/worker-db";

const ISSUER = "http://localhost:8080/realms/wireflow";
const TOKEN_ENDPOINT = `${ISSUER}/protocol/openid-connect/token`;
const CLIENT_ID = "wireflow-editor-web";

describe("Integrated OAuth Callback: Nonce + Client Roles + Prisma + __Host- Cookie", () => {
  const { schemaName, prisma } = createWorkerPrismaClient(import.meta.url);
  const cookieSecret = randomBytes(32);

  let privateKey: CryptoKey;
  let publicKey: CryptoKey;

  beforeAll(async () => {
    const kp = await generateKeyPair("RS256");
    privateKey = kp.privateKey;
    publicKey = kp.publicKey;
  });

  afterEach(async () => {
    await resetWorkerSchemaData(prisma, schemaName);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  function signIdToken(params: {
    sub: string;
    email: string;
    emailVerified: boolean;
    nonce: string;
    resourceAccess: Record<string, { roles: string[] }>;
  }) {
    return new SignJWT({
      email: params.email,
      email_verified: params.emailVerified,
      nonce: params.nonce,
      resource_access: params.resourceAccess,
    })
      .setProtectedHeader({ alg: "RS256" })
      .setSubject(params.sub)
      .setIssuer(ISSUER)
      .setAudience(CLIENT_ID)
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(privateKey);
  }

  it("provisions User in Postgres, scopes roles to CLIENT_ID, clears PKCE cookie, and sets encrypted __Host- session cookie", async () => {
    const idToken = await signIdToken({
      sub: "kc-sub-andres-integrated",
      email: "andres@wireflow.local",
      emailVerified: true,
      nonce: "nonce-valid-001",
      resourceAccess: {
        [CLIENT_ID]: { roles: ["editor-write"] },
        "nutriscan360-web": { roles: ["wireflow-admin"] },
      },
    });

    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          access_token: "mock-access-token",
          id_token: idToken,
          expires_in: 300,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const handleCallback = createIntegratedOAuthCallbackHandler({
      prisma,
      replayStore: createPrismaPkceReplayStore(prisma),
      secretKey: cookieSecret,
      secureCookie: true,
      ttlSeconds: 900,
      oidcPublicKey: publicKey,
      issuer: ISSUER,
      clientId: CLIENT_ID,
      tokenExchange: {
        tokenEndpoint: TOKEN_ENDPOINT,
        clientId: CLIENT_ID,
        redirectUri: "https://wireflow.local/api/auth/callback",
        fetchImpl: mockFetch,
      },
    });

    const verifier = randomBytes(32).toString("base64url");
    const pkceCookie = await sealPkceCookieValue(
      {
        state: "state-integrated-001",
        codeVerifier: verifier,
        nonce: "nonce-valid-001",
      },
      cookieSecret
    );

    const res = await handleCallback({
      queryState: "state-integrated-001",
      queryCode: "auth-code-001",
      rawPkceCookie: pkceCookie,
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      authenticated: boolean;
      userId: string;
      sub: string;
      roles: string[];
      provisioningAction: string;
    };

    expect(body.authenticated).toBe(true);
    expect(body.sub).toBe("kc-sub-andres-integrated");
    expect(body.roles).toEqual(["editor-write"]);
    expect(body.provisioningAction).toBe("created");

    const dbUser = await prisma.user.findUnique({
      where: { keycloakSub: "kc-sub-andres-integrated" },
    });
    expect(dbUser?.id).toBe(body.userId);
    expect(dbUser?.email).toBe("andres@wireflow.local");

    const cookies = res.headers.getSetCookie().map(parseSetCookieAttributes);
    const sessionCookie = cookies.find((c) => c.name === SESSION_COOKIE_NAME);
    const clearedPkce = cookies.find((c) => c.name === PKCE_COOKIE_NAME);

    expect(sessionCookie?.secure).toBe(true);
    expect(sessionCookie?.httponly).toBe(true);
    expect(sessionCookie?.path).toBe("/");
    expect(sessionCookie?.domain).toBeUndefined();

    const unsealed = await unsealSessionToken(
      String(sessionCookie!.value),
      cookieSecret
    );
    expect(unsealed.sub).toBe("kc-sub-andres-integrated");
    expect(unsealed.roles).toEqual(["editor-write"]);

    expect(clearedPkce?.value).toBe("");
    expect(clearedPkce?.["max-age"]).toBe("0");
  });

  it("rejects ID token with mismatched nonce and does not create a User or session cookie", async () => {
    const idTokenWithWrongNonce = await signIdToken({
      sub: "kc-sub-slipped-token",
      email: "slipped@wireflow.local",
      emailVerified: true,
      nonce: "nonce-from-different-login",
      resourceAccess: {
        [CLIENT_ID]: { roles: ["editor-write"] },
      },
    });

    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          access_token: "mock-access-token",
          id_token: idTokenWithWrongNonce,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const handleCallback = createIntegratedOAuthCallbackHandler({
      prisma,
      replayStore: createPrismaPkceReplayStore(prisma),
      secretKey: cookieSecret,
      secureCookie: true,
      ttlSeconds: 900,
      oidcPublicKey: publicKey,
      issuer: ISSUER,
      clientId: CLIENT_ID,
      tokenExchange: {
        tokenEndpoint: TOKEN_ENDPOINT,
        clientId: CLIENT_ID,
        redirectUri: "https://wireflow.local/api/auth/callback",
        fetchImpl: mockFetch,
      },
    });

    const pkceCookie = await sealPkceCookieValue(
      {
        state: "state-nonce-check",
        codeVerifier: "verifier-nonce-check",
        nonce: "nonce-this-flow-started",
      },
      cookieSecret
    );

    const res = await handleCallback({
      queryState: "state-nonce-check",
      queryCode: "auth-code-nonce-check",
      rawPkceCookie: pkceCookie,
    });

    expect(res.status).toBe(401);
    const body = (await res.json()) as { error: string };
    expect(body.error.toLowerCase()).toContain("nonce");

    const userCount = await prisma.user.count();
    expect(userCount).toBe(0);

    const cookies = res.headers.getSetCookie().map(parseSetCookieAttributes);
    expect(cookies.some((c) => c.name === SESSION_COOKIE_NAME)).toBe(false);
    expect(
      cookies.some((c) => c.name === PKCE_COOKIE_NAME && c["max-age"] === "0")
    ).toBe(true);
  });

  it("replaying the exact same callback request after a successful login returns 401 and does not issue a second session", async () => {
    const idToken = await signIdToken({
      sub: "kc-sub-replay-check",
      email: "replay@wireflow.local",
      emailVerified: true,
      nonce: "nonce-replay-001",
      resourceAccess: {
        [CLIENT_ID]: { roles: ["editor-write"] },
      },
    });

    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          access_token: "mock-access-token",
          id_token: idToken,
          expires_in: 300,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const handleCallback = createIntegratedOAuthCallbackHandler({
      prisma,
      replayStore: createPrismaPkceReplayStore(prisma),
      secretKey: cookieSecret,
      secureCookie: true,
      ttlSeconds: 900,
      oidcPublicKey: publicKey,
      issuer: ISSUER,
      clientId: CLIENT_ID,
      tokenExchange: {
        tokenEndpoint: TOKEN_ENDPOINT,
        clientId: CLIENT_ID,
        redirectUri: "https://wireflow.local/api/auth/callback",
        fetchImpl: mockFetch,
      },
    });

    const pkceCookie = await sealPkceCookieValue(
      {
        state: "state-replay-001",
        codeVerifier: randomBytes(32).toString("base64url"),
        nonce: "nonce-replay-001",
      },
      cookieSecret
    );

    const callbackInput = {
      queryState: "state-replay-001",
      queryCode: "auth-code-replay-001",
      rawPkceCookie: pkceCookie,
    };

    const firstRes = await handleCallback(callbackInput);
    expect(firstRes.status).toBe(200);
    const firstCookies = firstRes.headers
      .getSetCookie()
      .map(parseSetCookieAttributes);
    expect(
      firstCookies.some(
        (c) => c.name === SESSION_COOKIE_NAME && Boolean(c.value)
      )
    ).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Replay the exact same callback request after successful login
    const replayRes = await handleCallback(callbackInput);
    expect(replayRes.status).toBe(401);

    const replayBody = (await replayRes.json()) as { error: string };
    expect(replayBody.error.toLowerCase()).toContain("replay");

    const replayCookies = replayRes.headers
      .getSetCookie()
      .map(parseSetCookieAttributes);
    expect(replayCookies.some((c) => c.name === SESSION_COOKIE_NAME)).toBe(false);
    expect(
      replayCookies.some(
        (c) => c.name === PKCE_COOKIE_NAME && c["max-age"] === "0"
      )
    ).toBe(true);

    // Replay must not call Keycloak a second time or create duplicate users
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(await prisma.user.count()).toBe(1);
  });

  it("rejects linking to an existing user when email_verified is false and issues no session cookie", async () => {
    const existing = await prisma.user.create({
      data: {
        name: "Target User",
        email: "target@wireflow.local",
        keycloakSub: null,
      },
    });

    const idToken = await signIdToken({
      sub: "kc-sub-unverified-attacker",
      email: "target@wireflow.local",
      emailVerified: false,
      nonce: "nonce-unverified-link-001",
      resourceAccess: {
        [CLIENT_ID]: { roles: ["editor-write"] },
      },
    });

    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          access_token: "mock-access-token",
          id_token: idToken,
          expires_in: 300,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const handleCallback = createIntegratedOAuthCallbackHandler({
      prisma,
      replayStore: createPrismaPkceReplayStore(prisma),
      secretKey: cookieSecret,
      secureCookie: true,
      ttlSeconds: 900,
      oidcPublicKey: publicKey,
      issuer: ISSUER,
      clientId: CLIENT_ID,
      tokenExchange: {
        tokenEndpoint: TOKEN_ENDPOINT,
        clientId: CLIENT_ID,
        redirectUri: "https://wireflow.local/api/auth/callback",
        fetchImpl: mockFetch,
      },
    });

    const pkceCookie = await sealPkceCookieValue(
      {
        state: "state-unverified-link-001",
        codeVerifier: randomBytes(32).toString("base64url"),
        nonce: "nonce-unverified-link-001",
      },
      cookieSecret
    );

    const res = await handleCallback({
      queryState: "state-unverified-link-001",
      queryCode: "auth-code-unverified-link-001",
      rawPkceCookie: pkceCookie,
    });

    expect(res.status).toBe(409);

    const reloaded = await prisma.user.findUniqueOrThrow({
      where: { id: existing.id },
    });
    expect(reloaded.keycloakSub).toBeNull();
    expect(await prisma.user.count()).toBe(1);

    const cookies = res.headers.getSetCookie().map(parseSetCookieAttributes);
    expect(cookies.some((c) => c.name === SESSION_COOKIE_NAME)).toBe(false);
    expect(
      cookies.some((c) => c.name === PKCE_COOKIE_NAME && c["max-age"] === "0")
    ).toBe(true);
  });

  it("avoids squatting on an unverified email for a brand-new user by falling back to a sub-scoped address", async () => {
    const idToken = await signIdToken({
      sub: "kc-sub-unverified-new",
      email: "unclaimed@wireflow.local",
      emailVerified: false,
      nonce: "nonce-unverified-new-001",
      resourceAccess: {
        [CLIENT_ID]: { roles: ["editor-read"] },
      },
    });

    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          access_token: "mock-access-token",
          id_token: idToken,
          expires_in: 300,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const handleCallback = createIntegratedOAuthCallbackHandler({
      prisma,
      replayStore: createPrismaPkceReplayStore(prisma),
      secretKey: cookieSecret,
      secureCookie: true,
      ttlSeconds: 900,
      oidcPublicKey: publicKey,
      issuer: ISSUER,
      clientId: CLIENT_ID,
      tokenExchange: {
        tokenEndpoint: TOKEN_ENDPOINT,
        clientId: CLIENT_ID,
        redirectUri: "https://wireflow.local/api/auth/callback",
        fetchImpl: mockFetch,
      },
    });

    const pkceCookie = await sealPkceCookieValue(
      {
        state: "state-unverified-new-001",
        codeVerifier: randomBytes(32).toString("base64url"),
        nonce: "nonce-unverified-new-001",
      },
      cookieSecret
    );

    const res = await handleCallback({
      queryState: "state-unverified-new-001",
      queryCode: "auth-code-unverified-new-001",
      rawPkceCookie: pkceCookie,
    });

    expect(res.status).toBe(200);

    const created = await prisma.user.findUniqueOrThrow({
      where: { keycloakSub: "kc-sub-unverified-new" },
    });
    expect(created.email).toBe(
      "kc-sub-unverified-new@keycloak.wireflow.local"
    );
    expect(
      await prisma.user.findUnique({
        where: { email: "unclaimed@wireflow.local" },
      })
    ).toBeNull();
  });
});

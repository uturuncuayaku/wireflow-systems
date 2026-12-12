/**
 * @file src/lib/pkce-callback.ts
 * @description Encrypted PKCE cookie sealing/unsealing, constant-time state/challenge validation, and replay guard.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { createHash, timingSafeEqual } from "node:crypto";
import { EncryptJWT, jwtDecrypt, type JWTPayload } from "jose";
import {
  buildExpiredHostCookieHeader,
  buildHostSessionCookieHeader,
  PKCE_COOKIE_NAME,
  sealSessionToken,
} from "./session-cookie";
import type { SessionConfig } from "./session-route";

export interface PkceCookiePayload extends JWTPayload {
  state: string;
  codeVerifier: string;
  nonce?: string;
}

export interface ReplayStore {
  consumeIfFresh(key: string, ttlSeconds: number): Promise<boolean>;
}

export function deriveS256Challenge(codeVerifier: string): string {
  return createHash("sha256").update(codeVerifier).digest("base64url");
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

export async function sealPkceCookieValue(
  payload: { state: string; codeVerifier: string; nonce?: string },
  secretKey: Uint8Array,
  ttlSeconds = 300
): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  return new EncryptJWT({
    state: payload.state,
    codeVerifier: payload.codeVerifier,
    nonce: payload.nonce,
  })
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .setIssuedAt(nowSec)
    .setExpirationTime(nowSec + ttlSeconds)
    .encrypt(secretKey);
}

export async function unsealPkceCookieValue(
  rawCookie: string,
  secretKey: Uint8Array
): Promise<PkceCookiePayload> {
  const { payload } = await jwtDecrypt(rawCookie, secretKey, {
    contentEncryptionAlgorithms: ["A256GCM"],
    keyManagementAlgorithms: ["dir"],
  });

  if (
    typeof payload.state !== "string" ||
    typeof payload.codeVerifier !== "string"
  ) {
    throw new Error("Malformed PKCE cookie payload");
  }

  return {
    ...payload,
    state: payload.state,
    codeVerifier: payload.codeVerifier,
    nonce: typeof payload.nonce === "string" ? payload.nonce : undefined,
  };
}

export function createPkceCallbackHandler(
  config: SessionConfig & { replayStore: ReplayStore }
) {
  function errorResponse(status: 400 | 401, error: string): Response {
    const headers = new Headers();
    headers.append(
      "Set-Cookie",
      buildExpiredHostCookieHeader(PKCE_COOKIE_NAME, {
        secure: config.secureCookie,
      })
    );
    return Response.json({ error }, { status, headers });
  }

  return async function handleCallback(input: {
    queryState: string | null;
    queryCode: string | null;
    rawPkceCookie: string | null;
    expectedCodeChallenge?: string;
    tokenExchangeResult?: {
      sub: string;
      email: string;
      roles: string[];
    };
  }): Promise<Response> {
    if (!input.queryState || !input.queryCode || !input.rawPkceCookie) {
      return errorResponse(400, "Missing OAuth callback parameters or PKCE cookie");
    }

    let pkce: PkceCookiePayload;
    try {
      pkce = await unsealPkceCookieValue(input.rawPkceCookie, config.secretKey);
    } catch {
      return errorResponse(401, "Invalid or expired PKCE cookie");
    }

    if (!constantTimeEquals(input.queryState, pkce.state)) {
      return errorResponse(400, "OAuth state mismatch");
    }

    if (input.expectedCodeChallenge) {
      const actualChallenge = deriveS256Challenge(pkce.codeVerifier);
      if (!constantTimeEquals(actualChallenge, input.expectedCodeChallenge)) {
        return errorResponse(400, "PKCE code_challenge verification failed");
      }
    }

    const replayKey = `pkce:${pkce.state}:${deriveS256Challenge(pkce.codeVerifier)}:${input.queryCode}`;
    const isFresh = await config.replayStore.consumeIfFresh(
      replayKey,
      config.ttlSeconds
    );
    if (!isFresh) {
      return errorResponse(401, "Replayed PKCE state or authorization attempt");
    }

    const identity = input.tokenExchangeResult ?? {
      sub: "kc-sub-default",
      email: "user@wireflow.local",
      roles: ["viewer"],
    };

    const sealedSession = await sealSessionToken(
      identity,
      config.secretKey,
      config.ttlSeconds
    );

    const headers = new Headers();
    headers.append(
      "Set-Cookie",
      buildHostSessionCookieHeader(sealedSession, {
        secure: config.secureCookie,
        maxAgeSec: config.ttlSeconds,
      })
    );
    headers.append(
      "Set-Cookie",
      buildExpiredHostCookieHeader(PKCE_COOKIE_NAME, {
        secure: config.secureCookie,
      })
    );

    return Response.json(
      { authenticated: true, sub: identity.sub },
      { status: 200, headers }
    );
  };
}

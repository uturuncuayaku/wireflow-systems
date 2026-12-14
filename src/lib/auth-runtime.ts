/**
 * @file src/lib/auth-runtime.ts
 * @description Shared runtime configuration, cookie parsing, and Keycloak JWKS public-key loader for Wireflow App Router auth endpoints.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills ts-file-headers, typescript-effectiveness, wireflow-systems-architecture
 * @date 2026-12-14
 */

import { createHash } from "node:crypto";
import { importJWK, type JWK } from "jose";

export interface AuthRuntimeConfig {
  issuer: string;
  clientId: string;
  appBaseUrl: string;
  redirectUri: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  jwksUri: string;
  secretKey: Uint8Array;
  secureCookie: boolean;
  ttlSeconds: number;
}

export function getAuthRuntimeConfig(): AuthRuntimeConfig {
  const issuer = (
    process.env.KEYCLOAK_ISSUER ?? "http://localhost:8180/realms/wireflow"
  ).replace(/\/+$/, "");
  const clientId = process.env.KEYCLOAK_CLIENT_ID ?? "editor-web";
  const appBaseUrl = (
    process.env.APP_BASE_URL ?? "http://localhost:3000"
  ).replace(/\/+$/, "");
  const rawSecret =
    process.env.SESSION_SECRET ?? "wireflow-dev-session-secret-change-me";
  const secretKey = createHash("sha256").update(rawSecret).digest();

  // __Host- cookies require Secure; modern browsers treat localhost as a secure context.
  const secureCookie = process.env.AUTH_COOKIE_SECURE !== "false";
  const ttlSeconds = Number(process.env.SESSION_TTL_SECONDS ?? "3600");

  return {
    issuer,
    clientId,
    appBaseUrl,
    redirectUri: `${appBaseUrl}/api/auth/callback`,
    authorizationEndpoint: `${issuer}/protocol/openid-connect/auth`,
    tokenEndpoint: `${issuer}/protocol/openid-connect/token`,
    jwksUri: `${issuer}/protocol/openid-connect/certs`,
    secretKey,
    secureCookie,
    ttlSeconds,
  };
}

export function readCookieFromHeader(
  cookieHeader: string | null,
  name: string
): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx > 0 && trimmed.slice(0, eqIdx) === name) {
      return trimmed.slice(eqIdx + 1);
    }
  }
  return null;
}

export async function fetchKeycloakSigningKey(
  jwksUri: string
): Promise<CryptoKey | Uint8Array> {
  const res = await fetch(jwksUri, {
    headers: { Accept: "application/json" },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Keycloak JWKS (${res.status})`);
  }
  const body = (await res.json()) as { keys?: JWK[] };
  const sigKey = body.keys?.find(
    (k) => k.use === "sig" && k.alg === "RS256" && k.kty === "RSA"
  );
  if (!sigKey) {
    throw new Error("Keycloak JWKS missing RS256 signing key");
  }
  return importJWK(sigKey, "RS256");
}

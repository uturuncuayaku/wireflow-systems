/**
 * @file src/app/api/auth/login/route.ts
 * @description Starts the Keycloak OIDC Authorization Code + PKCE (S256) login flow and stores state, nonce, and verifier in an encrypted __Host- cookie.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills ts-file-headers, typescript-effectiveness, wireflow-systems-architecture
 * @date 2026-12-14
 */

import { randomBytes } from "node:crypto";
import { getAuthRuntimeConfig } from "@/lib/auth-runtime";
import {
  deriveS256Challenge,
  sealPkceCookieValue,
} from "@/lib/pkce-callback";
import { PKCE_COOKIE_NAME } from "@/lib/session-cookie";

function buildPkceCookieHeader(
  sealedValue: string,
  options: { secure: boolean; maxAgeSec: number }
): string {
  const parts = [
    `${PKCE_COOKIE_NAME}=${sealedValue}`,
    "Path=/",
    `Max-Age=${Math.floor(options.maxAgeSec)}`,
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (options.secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export async function GET(): Promise<Response> {
  const config = getAuthRuntimeConfig();

  const state = randomBytes(24).toString("base64url");
  const nonce = randomBytes(24).toString("base64url");
  const codeVerifier = randomBytes(32).toString("base64url");
  const codeChallenge = deriveS256Challenge(codeVerifier);

  const sealedPkce = await sealPkceCookieValue(
    { state, codeVerifier, nonce },
    config.secretKey,
    300
  );

  const authorizeUrl = new URL(config.authorizationEndpoint);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("client_id", config.clientId);
  authorizeUrl.searchParams.set("redirect_uri", config.redirectUri);
  authorizeUrl.searchParams.set("scope", "openid email profile");
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("nonce", nonce);
  authorizeUrl.searchParams.set("code_challenge", codeChallenge);
  authorizeUrl.searchParams.set("code_challenge_method", "S256");

  const headers = new Headers();
  headers.set("Location", authorizeUrl.toString());
  headers.append(
    "Set-Cookie",
    buildPkceCookieHeader(sealedPkce, {
      secure: config.secureCookie,
      maxAgeSec: 300,
    })
  );

  return new Response(null, { status: 302, headers });
}

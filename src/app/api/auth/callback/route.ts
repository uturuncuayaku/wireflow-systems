/**
 * @file src/app/api/auth/callback/route.ts
 * @description Handles the Keycloak OIDC redirect callback using the tested integrated OAuth callback orchestrator and redirects signed-in users back to the editor.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills ts-file-headers, typescript-effectiveness, wireflow-systems-architecture
 * @date 2026-12-14
 */

import {
  fetchKeycloakSigningKey,
  getAuthRuntimeConfig,
  readCookieFromHeader,
} from "@/lib/auth-runtime";
import { createIntegratedOAuthCallbackHandler } from "@/lib/integrated-oauth-callback";
import { prisma } from "@/lib/prisma";
import { createPrismaPkceReplayStore } from "@/lib/prisma-pkce-replay-store";
import { PKCE_COOKIE_NAME } from "@/lib/session-cookie";

export async function GET(req: Request): Promise<Response> {
  const config = getAuthRuntimeConfig();
  const url = new URL(req.url);

  let oidcPublicKey: CryptoKey | Uint8Array;
  try {
    oidcPublicKey = await fetchKeycloakSigningKey(config.jwksUri);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Unable to load Keycloak JWKS";
    return Response.json({ error: message }, { status: 502 });
  }

  const handleCallback = createIntegratedOAuthCallbackHandler({
    prisma,
    replayStore: createPrismaPkceReplayStore(prisma),
    secretKey: config.secretKey,
    secureCookie: config.secureCookie,
    ttlSeconds: config.ttlSeconds,
    oidcPublicKey,
    issuer: config.issuer,
    clientId: config.clientId,
    tokenExchange: {
      tokenEndpoint: config.tokenEndpoint,
      clientId: config.clientId,
      redirectUri: config.redirectUri,
      timeoutMs: 5000,
    },
  });

  const result = await handleCallback({
    queryState: url.searchParams.get("state"),
    queryCode: url.searchParams.get("code"),
    rawPkceCookie: readCookieFromHeader(
      req.headers.get("cookie"),
      PKCE_COOKIE_NAME
    ),
  });

  // On success, forward the browser to "/" while keeping both Set-Cookie headers.
  if (result.ok) {
    const headers = new Headers();
    for (const cookie of result.headers.getSetCookie()) {
      headers.append("Set-Cookie", cookie);
    }
    headers.set("Location", `${config.appBaseUrl}/`);
    return new Response(null, { status: 302, headers });
  }

  return result;
}

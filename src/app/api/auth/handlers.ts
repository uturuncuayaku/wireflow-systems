/**
 * @file src/app/api/auth/handlers.ts
 * @description OAuth callback and logout lifecycle handlers managing __Host- session and PKCE cookie cleanup.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import {
  buildExpiredHostCookieHeader,
  buildHostSessionCookieHeader,
  PKCE_COOKIE_NAME,
  sealSessionToken,
  SESSION_COOKIE_NAME,
} from "../../../lib/session-cookie";
import type { SessionConfig } from "../../../lib/session-route";

export function createAuthLifecycleHandlers(config: SessionConfig) {
  async function handleOAuthCallback(params: {
    sub: string;
    email: string;
    roles: string[];
  }): Promise<Response> {
    const sealed = await sealSessionToken(
      params,
      config.secretKey,
      config.ttlSeconds
    );

    const headers = new Headers();
    headers.append(
      "Set-Cookie",
      buildHostSessionCookieHeader(sealed, {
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
      { authenticated: true, sub: params.sub },
      { status: 200, headers }
    );
  }

  async function handleLogout(): Promise<Response> {
    const headers = new Headers();
    headers.append(
      "Set-Cookie",
      buildExpiredHostCookieHeader(SESSION_COOKIE_NAME, {
        secure: config.secureCookie,
      })
    );

    return Response.json({ loggedOut: true }, { status: 200, headers });
  }

  return { handleOAuthCallback, handleLogout };
}

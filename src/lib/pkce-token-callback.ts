/**
 * @file src/lib/pkce-token-callback.ts
 * @description Full OAuth PKCE callback orchestrator combining replay protection, token exchange, and session minting.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import {
  buildExpiredHostCookieHeader,
  buildHostSessionCookieHeader,
  PKCE_COOKIE_NAME,
  sealSessionToken,
} from "./session-cookie";
import type { SessionConfig } from "./session-route";
import {
  deriveS256Challenge,
  unsealPkceCookieValue,
  type ReplayStore,
} from "./pkce-callback";
import {
  exchangeAuthorizationCodeForTokens,
  TokenExchangeError,
  type TokenExchangeConfig,
} from "./keycloak-token-exchange";

export function createFullPkceCallbackHandler(
  config: SessionConfig & {
    replayStore: ReplayStore;
    tokenExchange: TokenExchangeConfig;
    resolveIdentityFromTokens: (tokens: {
      accessToken: string;
      idToken?: string;
    }) => Promise<{ sub: string; email: string; roles: string[] }>;
  }
) {
  function errorResponse(status: number, error: string): Response {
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
  }): Promise<Response> {
    if (!input.queryState || !input.queryCode || !input.rawPkceCookie) {
      return errorResponse(400, "Missing callback parameters or PKCE cookie");
    }

    let pkce;
    try {
      pkce = await unsealPkceCookieValue(input.rawPkceCookie, config.secretKey);
    } catch {
      return errorResponse(401, "Invalid or expired PKCE cookie");
    }

    if (input.queryState !== pkce.state) {
      return errorResponse(400, "OAuth state mismatch");
    }

    const replayKey = `pkce:${pkce.state}:${deriveS256Challenge(pkce.codeVerifier)}:${input.queryCode}`;
    const isFresh = await config.replayStore.consumeIfFresh(
      replayKey,
      config.ttlSeconds
    );
    if (!isFresh) {
      return errorResponse(401, "Replayed OAuth callback attempt");
    }

    let tokens;
    try {
      tokens = await exchangeAuthorizationCodeForTokens(
        { code: input.queryCode, codeVerifier: pkce.codeVerifier },
        config.tokenExchange
      );
    } catch (err) {
      if (err instanceof TokenExchangeError) {
        return errorResponse(err.httpStatus, err.message);
      }
      return errorResponse(502, "Unexpected token exchange error");
    }

    const identity = await config.resolveIdentityFromTokens(tokens);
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

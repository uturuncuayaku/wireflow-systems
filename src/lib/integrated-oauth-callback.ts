/**
 * @file src/lib/integrated-oauth-callback.ts
 * @description End-to-end OAuth callback orchestrator combining PKCE validation, PostgreSQL replay protection, token exchange, RS256 ID token nonce verification, client-scoped roles, atomic User provisioning, and __Host- session cookie minting.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills ts-file-headers, typescript-effectiveness, wireflow-systems-architecture
 * @date 2026-12-12
 */

import type { PrismaClient } from "@prisma/client";
import {
  extractClientScopedRoles,
  OidcVerificationError,
  verifyKeycloakIdToken,
} from "./keycloak-oidc-verify";
import {
  exchangeAuthorizationCodeForTokens,
  TokenExchangeError,
  type TokenExchangeConfig,
} from "./keycloak-token-exchange";
import {
  deriveS256Challenge,
  unsealPkceCookieValue,
  type ReplayStore,
} from "./pkce-callback";
import { provisionOrLinkKeycloakUser } from "./provision-keycloak-user";
import {
  buildExpiredHostCookieHeader,
  buildHostSessionCookieHeader,
  PKCE_COOKIE_NAME,
  sealSessionToken,
} from "./session-cookie";
import type { SessionConfig } from "./session-route";

export interface IntegratedCallbackConfig extends SessionConfig {
  prisma: PrismaClient;
  replayStore: ReplayStore;
  tokenExchange: TokenExchangeConfig;
  oidcPublicKey: CryptoKey | Uint8Array;
  issuer: string;
  clientId: string;
  nowSec?: () => number;
}

export function createIntegratedOAuthCallbackHandler(
  config: IntegratedCallbackConfig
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
      return errorResponse(400, "Missing OAuth parameters or PKCE cookie");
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

    if (!pkce.nonce) {
      return errorResponse(400, "Missing nonce in PKCE session state");
    }

    // Consume replay key before token exchange so replayed callbacks cannot hit Keycloak.
    const replayKey = `oauth-cb:${pkce.state}:${deriveS256Challenge(pkce.codeVerifier)}:${input.queryCode}`;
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
      return errorResponse(502, "Token exchange failed");
    }

    if (!tokens.idToken) {
      return errorResponse(401, "Token response missing id_token");
    }

    let claims;
    try {
      claims = await verifyKeycloakIdToken(
        tokens.idToken,
        config.oidcPublicKey,
        {
          issuer: config.issuer,
          audience: config.clientId,
          expectedNonce: pkce.nonce,
        }
      );
    } catch (err) {
      if (err instanceof OidcVerificationError) {
        return errorResponse(401, err.message);
      }
      return errorResponse(401, "ID token verification failed");
    }

    const sub = typeof claims.sub === "string" ? claims.sub : "";
    const email = typeof claims.email === "string" ? claims.email : undefined;
    const emailVerified = claims.email_verified === true;
    const roles = extractClientScopedRoles(claims, config.clientId);

    const provisioned = await provisionOrLinkKeycloakUser(config.prisma, {
      sub,
      email,
      emailVerified,
    });

    if (!provisioned.ok) {
      const status = provisioned.code === "MISSING_SUB" ? 401 : 409;
      return errorResponse(status, provisioned.message);
    }

    const sealedSession = await sealSessionToken(
      {
        sub: provisioned.user.keycloakSub ?? sub,
        email: provisioned.user.email,
        roles,
      },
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
      {
        authenticated: true,
        userId: provisioned.user.id,
        sub: provisioned.user.keycloakSub,
        roles,
        provisioningAction: provisioned.action,
      },
      { status: 200, headers }
    );
  };
}

/**
 * @file src/lib/keycloak-oidc-verify.ts
 * @description OIDC ID token verification with pinned RS256, requiredClaims, nonce binding, and strict client-scoped role extraction.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills ts-file-headers, typescript-effectiveness, wireflow-systems-architecture
 * @date 2026-12-12
 */

import { jwtVerify, type JWTPayload } from "jose";

export interface IdTokenVerifyOptions {
  issuer: string;
  audience: string;
  expectedNonce: string;
  clockToleranceSec?: number;
}

export class OidcVerificationError extends Error {
  readonly code: "MISSING_NONCE" | "NONCE_MISMATCH" | "TOKEN_INVALID";

  constructor(code: OidcVerificationError["code"], message: string) {
    super(message);
    this.name = "OidcVerificationError";
    this.code = code;
  }
}

export async function verifyKeycloakIdToken(
  idToken: string,
  publicKey: CryptoKey | Uint8Array,
  options: IdTokenVerifyOptions
): Promise<JWTPayload> {
  if (!options.expectedNonce) {
    throw new OidcVerificationError(
      "MISSING_NONCE",
      "Expected browser nonce is missing"
    );
  }

  let payload: JWTPayload;
  try {
    const verified = await jwtVerify(idToken, publicKey, {
      algorithms: ["RS256"],
      issuer: options.issuer,
      audience: options.audience,
      requiredClaims: ["exp", "sub"],
      clockTolerance: options.clockToleranceSec ?? 0,
    });
    payload = verified.payload;
  } catch (err) {
    throw new OidcVerificationError(
      "TOKEN_INVALID",
      err instanceof Error ? err.message : "ID token verification failed"
    );
  }

  if (typeof payload.nonce !== "string" || payload.nonce.length === 0) {
    throw new OidcVerificationError(
      "MISSING_NONCE",
      "ID token missing nonce claim"
    );
  }

  if (payload.nonce !== options.expectedNonce) {
    throw new OidcVerificationError(
      "NONCE_MISMATCH",
      "ID token nonce does not match initiated login nonce"
    );
  }

  return payload;
}

/**
 * Extracts roles strictly from `resource_access[clientId].roles` so roles
 * defined under another clientId (e.g., nutriscan360-web) cannot cross over.
 */
export function extractClientScopedRoles(
  claims: Record<string, unknown>,
  clientId: string
): string[] {
  if (!clientId.trim()) {
    return [];
  }

  const resourceAccess = claims.resource_access;
  if (typeof resourceAccess !== "object" || resourceAccess === null) {
    return [];
  }

  const clientEntry = (resourceAccess as Record<string, unknown>)[clientId];
  if (typeof clientEntry !== "object" || clientEntry === null) {
    return [];
  }

  const rawRoles = (clientEntry as Record<string, unknown>).roles;
  if (!Array.isArray(rawRoles)) {
    return [];
  }

  return Array.from(
    new Set(
      rawRoles.filter(
        (role): role is string =>
          typeof role === "string" && role.trim().length > 0
      )
    )
  );
}

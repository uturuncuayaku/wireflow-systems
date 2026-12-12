/**
 * @file src/lib/jose-session.ts
 * @description Asymmetric JWT verification helper backed by jose jwtVerify.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { jwtVerify, type JWTPayload } from "jose";

export interface VerifyTokenOptions {
  issuer: string;
  audience: string;
  clockToleranceSec?: number;
}

export async function verifyBearerToken(
  token: string,
  publicKey: CryptoKey | Uint8Array,
  options: VerifyTokenOptions
): Promise<JWTPayload> {
  const { payload } = await jwtVerify(token, publicKey, {
    issuer: options.issuer,
    audience: options.audience,
    clockTolerance: options.clockToleranceSec ?? 0,
  });
  return payload;
}

/**
 * @file src/lib/session-cookie.ts
 * @description A256GCM JWE session token sealing/unsealing and __Host- Set-Cookie header builders.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { EncryptJWT, jwtDecrypt, type JWTPayload } from "jose";

export const SESSION_COOKIE_NAME = "__Host-wireflow_session";
export const PKCE_COOKIE_NAME = "__Host-wireflow_pkce";

export interface SessionClaims {
  sub: string;
  email: string;
  roles: string[];
}

export interface SessionPayload extends JWTPayload {
  sub: string;
  email: string;
  roles: string[];
}

export interface SessionCookieOptions {
  secure: boolean;
  maxAgeSec: number;
  path?: string;
}

export async function sealSessionToken(
  payload: SessionClaims,
  secretKey: Uint8Array,
  ttlSeconds: number
): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);

  return new EncryptJWT({
    sub: payload.sub,
    email: payload.email,
    roles: payload.roles,
  })
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .setSubject(payload.sub)
    .setIssuedAt(nowSec)
    .setExpirationTime(nowSec + ttlSeconds)
    .encrypt(secretKey);
}

export async function unsealSessionToken(
  token: string,
  secretKey: Uint8Array
): Promise<SessionPayload> {
  const { payload } = await jwtDecrypt(token, secretKey, {
    contentEncryptionAlgorithms: ["A256GCM"],
    keyManagementAlgorithms: ["dir"],
    requiredClaims: ["exp"],
  });

  if (typeof payload.sub !== "string" || typeof payload.email !== "string") {
    throw new Error("Invalid session payload claims");
  }

  return {
    ...payload,
    sub: payload.sub,
    email: payload.email,
    roles: Array.isArray(payload.roles)
      ? payload.roles.filter((r): r is string => typeof r === "string")
      : [],
  };
}

export function buildHostSessionCookieHeader(
  token: string,
  options: SessionCookieOptions
): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${token}`,
    `Path=${options.path ?? "/"}`,
    `Max-Age=${Math.floor(options.maxAgeSec)}`,
    "HttpOnly",
    "SameSite=Lax",
  ];

  if (options.secure) {
    parts.push("Secure");
  }

  return parts.join("; ");
}

export function buildExpiredHostCookieHeader(
  cookieName: string,
  options: { secure: boolean; path?: string }
): string {
  if (!cookieName.startsWith("__Host-")) {
    throw new Error(`Expected __Host- prefixed cookie name, got: ${cookieName}`);
  }

  const parts = [
    `${cookieName}=`,
    `Path=${options.path ?? "/"}`,
    "Max-Age=0",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    "HttpOnly",
    "SameSite=Lax",
  ];

  if (options.secure) {
    parts.push("Secure");
  }

  return parts.join("; ");
}

export function parseSetCookieAttributes(
  header: string
): Record<string, string | boolean> {
  const segments = header.split(";").map((s) => s.trim());
  const parsed: Record<string, string | boolean> = {};

  if (segments[0]) {
    const eqIdx = segments[0].indexOf("=");
    if (eqIdx > 0) {
      parsed.name = segments[0].slice(0, eqIdx);
      parsed.value = segments[0].slice(eqIdx + 1);
    }
  }

  for (const attr of segments.slice(1)) {
    const eqIdx = attr.indexOf("=");
    if (eqIdx === -1) {
      parsed[attr.toLowerCase()] = true;
    } else {
      const key = attr.slice(0, eqIdx).trim().toLowerCase();
      const val = attr.slice(eqIdx + 1).trim();
      parsed[key] = val;
    }
  }

  return parsed;
}

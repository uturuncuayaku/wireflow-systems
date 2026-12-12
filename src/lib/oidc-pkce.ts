import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function generateCodeVerifier(): string {
  return randomBytes(32).toString("base64url");
}

export function deriveS256CodeChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function verifyCodeChallenge(
  verifier: string,
  expectedChallenge: string
): boolean {
  const actual = Buffer.from(deriveS256CodeChallenge(verifier), "utf8");
  const expected = Buffer.from(expectedChallenge, "utf8");
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export function normalizeKeycloakRoles(claims: {
  realm_access?: { roles?: unknown };
  resource_access?: Record<string, { roles?: unknown }>;
}): string[] {
  const roles = new Set<string>();
  const realmRoles = claims?.realm_access?.roles;
  if (Array.isArray(realmRoles)) {
    for (const r of realmRoles) {
      if (typeof r === "string") roles.add(r);
    }
  }
  const resourceAccess = claims?.resource_access;
  if (resourceAccess && typeof resourceAccess === "object") {
    for (const client of Object.values(resourceAccess)) {
      if (Array.isArray(client?.roles)) {
        for (const r of client.roles) {
          if (typeof r === "string") roles.add(r);
        }
      }
    }
  }
  return Array.from(roles);
}

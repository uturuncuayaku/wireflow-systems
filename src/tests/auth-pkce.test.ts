/**
 * @file src/tests/auth-pkce.test.ts
 * @description Vitest unit tests for PKCE S256 generation, verification, and Keycloak role normalization.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { describe, expect, it } from "vitest";
import {
  deriveS256CodeChallenge,
  generateCodeVerifier,
  normalizeKeycloakRoles,
  verifyCodeChallenge,
} from "../lib/oidc-pkce";

describe("OIDC PKCE (S256) & Claims Normalization", () => {
  it("generates a high-entropy base64url verifier and matching S256 challenge", () => {
    const verifier = generateCodeVerifier();
    const challenge = deriveS256CodeChallenge(verifier);

    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(challenge).not.toContain("=");
    expect(challenge).not.toContain("+");
    expect(challenge).not.toContain("/");
    expect(verifyCodeChallenge(verifier, challenge)).toBe(true);
  });

  it("rejects mismatched verifiers", () => {
    const verifier = generateCodeVerifier();
    const challenge = deriveS256CodeChallenge(verifier);
    const otherVerifier = generateCodeVerifier();

    expect(verifyCodeChallenge(otherVerifier, challenge)).toBe(false);
  });

  it("defensively normalizes missing or partial Keycloak role claims", () => {
    expect(normalizeKeycloakRoles({})).toEqual([]);
    expect(
      normalizeKeycloakRoles({
        realm_access: { roles: ["editor-write", "wireflow-admin"] },
        resource_access: { "wireflow-app": { roles: ["editor-write", "doc-audit"] } },
      })
    ).toEqual(["editor-write", "wireflow-admin", "doc-audit"]);
  });
});

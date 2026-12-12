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
        realm_access: { roles: ["ajaia-editor", "wireflow-admin"] },
        resource_access: { "wireflow-app": { roles: ["ajaia-editor", "doc-audit"] } },
      })
    ).toEqual(["ajaia-editor", "wireflow-admin", "doc-audit"]);
  });
});

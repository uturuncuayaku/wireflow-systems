/**
 * @file src/tests/keycloak-jose.test.ts
 * @description Vitest suite for Keycloak role normalization and RS256 jose JWT verification.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { generateKeyPair, SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { normalizeKeycloakRoles } from "../lib/keycloak-claims";
import { verifyBearerToken } from "../lib/jose-session";

const ISSUER = "http://localhost:8080/realms/wireflow";
const AUDIENCE = "wireflow-editor-web";

describe("Keycloak Role-Claim Normalization", () => {
  it("merges and deduplicates realm and client roles", () => {
    const normalized = normalizeKeycloakRoles(
      {
        sub: "kc-user-123",
        realm_access: { roles: ["offline_access", "editor-write", "editor-write"] },
        resource_access: {
          "wireflow-editor-web": {
            roles: ["editor-write", "doc-publisher"],
          },
          "other-client": {
            roles: ["other-admin"],
          },
        },
      },
      "wireflow-editor-web"
    );

    expect(normalized.realmRoles).toEqual(["offline_access", "editor-write"]);
    expect(normalized.clientRoles).toEqual(["editor-write", "doc-publisher"]);
    expect(normalized.allRoles).toEqual([
      "offline_access",
      "editor-write",
      "doc-publisher",
    ]);
  });

  it("handles missing or malformed realm_access and resource_access safely", () => {
    const normalized = normalizeKeycloakRoles(
      {
        sub: "kc-user-456",
        realm_access: { roles: "not-an-array" },
        resource_access: {
          "wireflow-editor-web": { roles: [123, null, "  ", "viewer"] },
        },
      },
      "wireflow-editor-web"
    );

    expect(normalized.realmRoles).toEqual([]);
    expect(normalized.clientRoles).toEqual(["viewer"]);
    expect(normalized.allRoles).toEqual(["viewer"]);
  });
});

describe("jose JWT Verification", () => {
  let privateKey: CryptoKey;
  let publicKey: CryptoKey;
  let otherPublicKey: CryptoKey;

  beforeAll(async () => {
    const pair = await generateKeyPair("RS256");
    privateKey = pair.privateKey;
    publicKey = pair.publicKey;

    const otherPair = await generateKeyPair("RS256");
    otherPublicKey = otherPair.publicKey;
  });

  it("verifies a valid RS256 token and normalizes claims", async () => {
    const jwt = await new SignJWT({
      email: "andres@wireflow.local",
      realm_access: { roles: ["wireflow-member"] },
      resource_access: {
        [AUDIENCE]: { roles: ["editor-write"] },
      },
    })
      .setProtectedHeader({ alg: "RS256" })
      .setSubject("kc-sub-andres")
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime("15m")
      .sign(privateKey);

    const payload = await verifyBearerToken(jwt, publicKey, {
      issuer: ISSUER,
      audience: AUDIENCE,
    });

    const roles = normalizeKeycloakRoles(payload, AUDIENCE);
    expect(payload.sub).toBe("kc-sub-andres");
    expect(roles.allRoles).toEqual(["wireflow-member", "editor-write"]);
  });

  it("rejects an expired token", async () => {
    const expiredJwt = await new SignJWT({ sub: "kc-sub-expired" })
      .setProtectedHeader({ alg: "RS256" })
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt(Math.floor(Date.now() / 1000) - 3600)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(privateKey);

    await expect(
      verifyBearerToken(expiredJwt, publicKey, {
        issuer: ISSUER,
        audience: AUDIENCE,
      })
    ).rejects.toThrow();
  });

  it("rejects mismatched audience, issuer, or signing key", async () => {
    const jwt = await new SignJWT({ sub: "kc-sub-test" })
      .setProtectedHeader({ alg: "RS256" })
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setExpirationTime("10m")
      .sign(privateKey);

    await expect(
      verifyBearerToken(jwt, publicKey, {
        issuer: ISSUER,
        audience: "wrong-audience",
      })
    ).rejects.toThrow();

    await expect(
      verifyBearerToken(jwt, publicKey, {
        issuer: "http://localhost:8080/realms/other-realm",
        audience: AUDIENCE,
      })
    ).rejects.toThrow();

    await expect(
      verifyBearerToken(jwt, otherPublicKey, {
        issuer: ISSUER,
        audience: AUDIENCE,
      })
    ).rejects.toThrow();
  });
});

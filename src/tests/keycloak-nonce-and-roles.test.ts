/**
 * @file src/tests/keycloak-nonce-and-roles.test.ts
 * @description Vitest suite for OIDC ID token nonce binding and strict client-scoped role extraction.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills ts-file-headers, typescript-effectiveness, wireflow-systems-architecture
 * @date 2026-12-12
 */

import { generateKeyPair, SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import {
  extractClientScopedRoles,
  OidcVerificationError,
  verifyKeycloakIdToken,
} from "../lib/keycloak-oidc-verify";

const ISSUER = "http://localhost:8080/realms/wireflow";
const CLIENT_ID = "wireflow-ajaia-web";

describe("OIDC Nonce Verification & Strict Client-Scoped Roles", () => {
  let privateKey: CryptoKey;
  let publicKey: CryptoKey;

  beforeAll(async () => {
    const pair = await generateKeyPair("RS256");
    privateKey = pair.privateKey;
    publicKey = pair.publicKey;
  });

  function signIdToken(extraClaims: Record<string, unknown>) {
    return new SignJWT(extraClaims)
      .setProtectedHeader({ alg: "RS256" })
      .setSubject("kc-sub-andres")
      .setIssuer(ISSUER)
      .setAudience(CLIENT_ID)
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(privateKey);
  }

  it("accepts a token when nonce matches the browser's initiated nonce", async () => {
    const token = await signIdToken({
      nonce: "nonce-session-alpha",
      email: "andres@wireflow.local",
      resource_access: {
        [CLIENT_ID]: { roles: ["ajaia-editor", "wireflow-admin"] },
      },
    });

    const payload = await verifyKeycloakIdToken(token, publicKey, {
      issuer: ISSUER,
      audience: CLIENT_ID,
      expectedNonce: "nonce-session-alpha",
    });

    expect(payload.sub).toBe("kc-sub-andres");
    expect(payload.nonce).toBe("nonce-session-alpha");
    expect(extractClientScopedRoles(payload, CLIENT_ID)).toEqual([
      "ajaia-editor",
      "wireflow-admin",
    ]);
  });

  it("rejects an ID token slipped in from another login with a different nonce", async () => {
    const tokenFromOtherLogin = await signIdToken({
      nonce: "nonce-from-another-login",
    });

    await expect(
      verifyKeycloakIdToken(tokenFromOtherLogin, publicKey, {
        issuer: ISSUER,
        audience: CLIENT_ID,
        expectedNonce: "nonce-this-browser-started",
      })
    ).rejects.toMatchObject<Partial<OidcVerificationError>>({
      name: "OidcVerificationError",
      code: "NONCE_MISMATCH",
    });
  });

  it("rejects an ID token that omits the nonce claim", async () => {
    const tokenWithoutNonce = await signIdToken({});

    await expect(
      verifyKeycloakIdToken(tokenWithoutNonce, publicKey, {
        issuer: ISSUER,
        audience: CLIENT_ID,
        expectedNonce: "nonce-expected",
      })
    ).rejects.toMatchObject<Partial<OidcVerificationError>>({
      name: "OidcVerificationError",
      code: "MISSING_NONCE",
    });
  });

  it("ignores roles from other clients even if they share the same role name", () => {
    const roles = extractClientScopedRoles(
      {
        realm_access: { roles: ["realm-only-role"] },
        resource_access: {
          "nutriscan360-web": { roles: ["wireflow-admin", "super-user"] },
          [CLIENT_ID]: { roles: ["ajaia-viewer", "ajaia-viewer", 42, null] },
        },
      },
      CLIENT_ID
    );

    expect(roles).toEqual(["ajaia-viewer"]);
    expect(roles).not.toContain("wireflow-admin");
    expect(roles).not.toContain("realm-only-role");
  });
});

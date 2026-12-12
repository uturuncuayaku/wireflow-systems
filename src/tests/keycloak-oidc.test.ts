/**
 * @file src/tests/keycloak-oidc.test.ts
 * @description Gated live Keycloak OIDC discovery smoke test (RUN_KEYCLOAK_TESTS=1).
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { describe, expect, it } from "vitest";

const runKeycloak = process.env.RUN_KEYCLOAK_TESTS === "1";

describe.skipIf(!runKeycloak)("Keycloak OIDC Discovery & Token Exchange", () => {
  it("fetches OpenID configuration from the local Keycloak realm", async () => {
    const issuer =
      process.env.KEYCLOAK_ISSUER ??
      "http://localhost:8080/realms/wireflow";
    const res = await fetch(`${issuer}/.well-known/openid-configuration`);

    expect(res.ok).toBe(true);
    const meta = (await res.json()) as {
      issuer?: string;
      token_endpoint?: string;
      jwks_uri?: string;
    };

    expect(meta.issuer).toBe(issuer);
    expect(meta.token_endpoint).toContain("/protocol/openid-connect/token");
    expect(meta.jwks_uri).toContain("/protocol/openid-connect/certs");
  });
});

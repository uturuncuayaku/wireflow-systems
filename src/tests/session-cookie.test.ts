/**
 * @file src/tests/session-cookie.test.ts
 * @description Vitest suite for A256GCM encrypted session tokens and __Host- cookie attributes.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildHostSessionCookieHeader,
  parseSetCookieAttributes,
  sealSessionToken,
  SESSION_COOKIE_NAME,
  unsealSessionToken,
} from "../lib/session-cookie";

describe("jose Encrypted Session Tokens", () => {
  const validKey = randomBytes(32);
  const wrongKey = randomBytes(32);

  it("encrypts and decrypts session claims without leaking plaintext PII", async () => {
    const sealed = await sealSessionToken(
      {
        sub: "kc-sub-andres",
        email: "andres@wireflow.local",
        roles: ["editor-write", "wireflow-admin"],
      },
      validKey,
      900
    );

    expect(sealed.split(".")).toHaveLength(5);
    expect(sealed).not.toContain("andres@wireflow.local");
    expect(sealed).not.toContain("kc-sub-andres");

    const unsealed = await unsealSessionToken(sealed, validKey);
    expect(unsealed.sub).toBe("kc-sub-andres");
    expect(unsealed.email).toBe("andres@wireflow.local");
    expect(unsealed.roles).toEqual(["editor-write", "wireflow-admin"]);
  });

  it("rejects tokens decrypted with a different key or tampered ciphertext", async () => {
    const sealed = await sealSessionToken(
      {
        sub: "kc-sub-1",
        email: "user1@wireflow.local",
        roles: ["viewer"],
      },
      validKey,
      900
    );

    await expect(unsealSessionToken(sealed, wrongKey)).rejects.toThrow();

    const parts = sealed.split(".");
    // Mutate the first character of the A256GCM tag (avoiding trailing base64url padding bits)
    const firstChar = parts[4][0] === "A" ? "B" : "A";
    parts[4] = `${firstChar}${parts[4].slice(1)}`;
    const tampered = parts.join(".");

    await expect(unsealSessionToken(tampered, validKey)).rejects.toThrow();
  });

  it("rejects expired session tokens", async () => {
    const expired = await sealSessionToken(
      {
        sub: "kc-sub-expired",
        email: "expired@wireflow.local",
        roles: ["viewer"],
      },
      validKey,
      -10
    );

    await expect(unsealSessionToken(expired, validKey)).rejects.toThrow();
  });
});

describe("__Host- Cookie Attributes", () => {
  it("enforces __Host- naming, Secure, Path=/, HttpOnly, SameSite=Lax, and no Domain", () => {
    const header = buildHostSessionCookieHeader("mock.jwe.token", {
      secure: true,
      maxAgeSec: 3600,
    });

    const attrs = parseSetCookieAttributes(header);

    expect(attrs.name).toBe(SESSION_COOKIE_NAME);
    expect(String(attrs.name).startsWith("__Host-")).toBe(true);
    expect(attrs.secure).toBe(true);
    expect(attrs.httponly).toBe(true);
    expect(attrs.path).toBe("/");
    expect(attrs["max-age"]).toBe("3600");
    expect(String(attrs.samesite).toLowerCase()).toBe("lax");
    expect(attrs.domain).toBeUndefined();
  });

  it("omits Secure flag only when explicitly configured for non-HTTPS local testing", () => {
    const header = buildHostSessionCookieHeader("mock.jwe.token", {
      secure: false,
      maxAgeSec: 600,
    });

    const attrs = parseSetCookieAttributes(header);
    expect(attrs.secure).toBeUndefined();
    expect(attrs.httponly).toBe(true);
    expect(attrs.path).toBe("/");
  });
});

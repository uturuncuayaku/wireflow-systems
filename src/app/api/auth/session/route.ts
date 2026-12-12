/**
 * @file src/app/api/auth/session/route.ts
 * @description Next.js App Router GET/POST endpoint for reading and minting encrypted __Host- session cookies.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { createHash } from "node:crypto";
import { createSessionRouteHandlers } from "@/lib/session-route";

function getSessionSecretKey(): Uint8Array {
  const rawSecret =
    process.env.SESSION_SECRET ?? "wireflow-dev-session-secret-change-me";
  return createHash("sha256").update(rawSecret).digest();
}

const { GET, POST } = createSessionRouteHandlers({
  secretKey: getSessionSecretKey(),
  secureCookie: process.env.NODE_ENV === "production",
  ttlSeconds: Number(process.env.SESSION_TTL_SECONDS ?? "3600"),
});

export { GET, POST };

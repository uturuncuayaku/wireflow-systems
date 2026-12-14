/**
 * @file src/app/api/auth/session/route.ts
 * @description Next.js App Router GET/POST endpoint for reading and minting encrypted __Host- session cookies.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { getAuthRuntimeConfig } from "@/lib/auth-runtime";
import { createSessionRouteHandlers } from "@/lib/session-route";

const config = getAuthRuntimeConfig();

const { GET, POST } = createSessionRouteHandlers({
  secretKey: config.secretKey,
  secureCookie: config.secureCookie,
  ttlSeconds: config.ttlSeconds,
});

export { GET, POST };

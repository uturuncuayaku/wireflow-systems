/**
 * @file src/lib/session-route.ts
 * @description Testable Request/Response session route handler factory.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import {
  buildHostSessionCookieHeader,
  sealSessionToken,
  SESSION_COOKIE_NAME,
  unsealSessionToken,
} from "./session-cookie";

export interface SessionConfig {
  secretKey: Uint8Array;
  secureCookie: boolean;
  ttlSeconds: number;
}

function readCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx > 0 && trimmed.slice(0, eqIdx) === name) {
      return trimmed.slice(eqIdx + 1);
    }
  }
  return null;
}

export function createSessionRouteHandlers(config: SessionConfig) {
  async function GET(req: Request): Promise<Response> {
    const rawToken = readCookieValue(
      req.headers.get("cookie"),
      SESSION_COOKIE_NAME
    );

    if (!rawToken) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    try {
      const session = await unsealSessionToken(rawToken, config.secretKey);
      return Response.json({
        authenticated: true,
        user: {
          sub: session.sub,
          email: session.email,
          roles: session.roles,
        },
      });
    } catch {
      return Response.json({ error: "Invalid session" }, { status: 401 });
    }
  }

  async function POST(req: Request): Promise<Response> {
    const body = (await req.json().catch(() => null)) as {
      sub?: unknown;
      email?: unknown;
      roles?: unknown;
    } | null;

    if (
      !body ||
      typeof body.sub !== "string" ||
      typeof body.email !== "string"
    ) {
      return Response.json(
        { error: "Missing sub or email" },
        { status: 400 }
      );
    }

    const roles = Array.isArray(body.roles)
      ? body.roles.filter((r): r is string => typeof r === "string")
      : [];

    const sealed = await sealSessionToken(
      { sub: body.sub, email: body.email, roles },
      config.secretKey,
      config.ttlSeconds
    );

    const setCookie = buildHostSessionCookieHeader(sealed, {
      secure: config.secureCookie,
      maxAgeSec: config.ttlSeconds,
    });

    return Response.json(
      { authenticated: true, sub: body.sub },
      {
        status: 200,
        headers: {
          "Set-Cookie": setCookie,
        },
      }
    );
  }

  return { GET, POST };
}

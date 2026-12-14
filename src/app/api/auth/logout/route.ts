/**
 * @file src/app/api/auth/logout/route.ts
 * @description Clears the encrypted __Host- session cookie and redirects back to the Wireflow editor home page.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills ts-file-headers, typescript-effectiveness, wireflow-systems-architecture
 * @date 2026-12-14
 */

import { getAuthRuntimeConfig } from "@/lib/auth-runtime";
import {
  buildExpiredHostCookieHeader,
  SESSION_COOKIE_NAME,
} from "@/lib/session-cookie";

export async function GET(): Promise<Response> {
  const config = getAuthRuntimeConfig();
  const logoutUrl = new URL(`${config.issuer}/protocol/openid-connect/logout`);
  logoutUrl.searchParams.set("client_id", config.clientId);
  logoutUrl.searchParams.set("post_logout_redirect_uri", `${config.appBaseUrl}/`);

  const headers = new Headers();
  headers.append(
    "Set-Cookie",
    buildExpiredHostCookieHeader(SESSION_COOKIE_NAME, {
      secure: config.secureCookie,
    })
  );
  headers.set("Location", logoutUrl.toString());
  return new Response(null, { status: 302, headers });
}

export async function POST(): Promise<Response> {
  const config = getAuthRuntimeConfig();
  const headers = new Headers();
  headers.append(
    "Set-Cookie",
    buildExpiredHostCookieHeader(SESSION_COOKIE_NAME, {
      secure: config.secureCookie,
    })
  );
  return Response.json({ loggedOut: true }, { status: 200, headers });
}

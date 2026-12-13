/**
 * @file src/lib/keycloak-token-exchange.ts
 * @description OAuth 2.1 authorization-code token exchanger with AbortController timeout and typed error mapping.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit
) => Promise<Response>;

export interface TokenExchangeConfig {
  tokenEndpoint: string;
  clientId: string;
  clientSecret?: string;
  redirectUri: string;
  timeoutMs?: number;
  fetchImpl?: FetchLike;
}

export interface ExchangedTokens {
  accessToken: string;
  idToken?: string;
  refreshToken?: string;
  expiresIn?: number;
}

export class TokenExchangeError extends Error {
  readonly code:
    | "TIMEOUT"
    | "NETWORK_ERROR"
    | "OAUTH_ERROR"
    | "INVALID_RESPONSE";
  readonly httpStatus: number;
  readonly oauthError?: string;

  constructor(
    code: TokenExchangeError["code"],
    httpStatus: number,
    message: string,
    oauthError?: string
  ) {
    super(message);
    this.name = "TokenExchangeError";
    this.code = code;
    this.httpStatus = httpStatus;
    this.oauthError = oauthError;
  }
}

export async function exchangeAuthorizationCodeForTokens(
  params: { code: string; codeVerifier: string },
  config: TokenExchangeConfig
): Promise<ExchangedTokens> {
  const fetchFn = config.fetchImpl ?? globalThis.fetch;
  const timeoutMs = config.timeoutMs ?? 5000;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: config.clientId,
    code: params.code,
    code_verifier: params.codeVerifier,
    redirect_uri: config.redirectUri,
  });

  if (config.clientSecret) {
    body.set("client_secret", config.clientSecret);
  }

  let response: Response;
  try {
    response = await fetchFn(config.tokenEndpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: body.toString(),
      signal: controller.signal,
    });
  } catch (err) {
    // Check both AbortError and TimeoutError (AbortSignal.timeout rejects with TimeoutError).
    // Note: 504 does NOT prove Keycloak didn't already consume the authorization code.
    if (
      controller.signal.aborted ||
      (err instanceof Error &&
        (err.name === "AbortError" || err.name === "TimeoutError"))
    ) {
      throw new TokenExchangeError(
        "TIMEOUT",
        504,
        `Keycloak token endpoint timed out after ${timeoutMs}ms`
      );
    }
    throw new TokenExchangeError(
      "NETWORK_ERROR",
      502,
      "Failed to reach Keycloak token endpoint"
    );
  } finally {
    clearTimeout(timer);
  }

  let json: Record<string, unknown> | null = null;
  try {
    json = (await response.json()) as Record<string, unknown>;
  } catch {
    json = null;
  }

  if (!response.ok) {
    const oauthErr =
      typeof json?.error === "string" ? json.error : "token_exchange_failed";
    const status =
      response.status >= 500 ? 502 : response.status === 401 ? 401 : 400;
    throw new TokenExchangeError(
      "OAUTH_ERROR",
      status,
      `Keycloak token error (${oauthErr})`,
      oauthErr
    );
  }

  if (!json || typeof json.access_token !== "string" || !json.access_token) {
    throw new TokenExchangeError(
      "INVALID_RESPONSE",
      502,
      "Keycloak token response missing access_token"
    );
  }

  return {
    accessToken: json.access_token,
    idToken: typeof json.id_token === "string" ? json.id_token : undefined,
    refreshToken:
      typeof json.refresh_token === "string" ? json.refresh_token : undefined,
    expiresIn:
      typeof json.expires_in === "number" ? json.expires_in : undefined,
  };
}

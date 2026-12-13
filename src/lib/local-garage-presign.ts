/**
 * @file src/lib/local-garage-presign.ts
 * @description Self-contained HMAC-SHA256 capability URL signer and verifier for local Docker Garage S3 storage.
 * @author Antigravity (Gemini 4 Hydrogen Medium)
 * @skills architecture-deck, personal-site-architecture
 * @date 2026-12-12
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import type {
  PresignedUrlSigner,
  PresignRequest,
} from "./presigned-asset-urls";

export interface LocalPresignPayload {
  method: "PUT" | "GET";
  bucket: string;
  key: string;
  contentType?: string;
  exp: number;
}

function signPayloadB64(
  payloadJson: string,
  signingSecret: Uint8Array
): string {
  return createHmac("sha256", signingSecret)
    .update(payloadJson, "utf8")
    .digest("base64url");
}

export function createHmacPresignToken(
  payload: LocalPresignPayload,
  signingSecret: Uint8Array
): string {
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const sig = signPayloadB64(encodedPayload, signingSecret);
  return `${encodedPayload}.${sig}`;
}

export function verifyHmacPresignToken(
  token: string,
  signingSecret: Uint8Array,
  nowSec = Math.floor(Date.now() / 1000)
): LocalPresignPayload | null {
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return null;

  const encodedPayload = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  const expectedSig = signPayloadB64(encodedPayload, signingSecret);

  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8")
    );
  } catch {
    return null;
  }

  if (typeof parsed !== "object" || parsed === null) return null;
  const obj = parsed as Record<string, unknown>;

  if (
    (obj.method !== "PUT" && obj.method !== "GET") ||
    typeof obj.bucket !== "string" ||
    typeof obj.key !== "string" ||
    typeof obj.exp !== "number"
  ) {
    return null;
  }

  if (obj.exp <= nowSec) {
    return null;
  }

  return {
    method: obj.method,
    bucket: obj.bucket,
    key: obj.key,
    contentType:
      typeof obj.contentType === "string" ? obj.contentType : undefined,
    exp: obj.exp,
  };
}

export function createLocalGarageSigner(options: {
  publicBaseUrl: string;
  signingSecret: Uint8Array;
  nowSec?: () => number;
}): PresignedUrlSigner {
  const getNow = options.nowSec ?? (() => Math.floor(Date.now() / 1000));
  const base = options.publicBaseUrl.replace(/\/+$/, "");

  return {
    async sign(req: PresignRequest): Promise<string> {
      const exp = getNow() + req.expiresInSec;
      const token = createHmacPresignToken(
        {
          method: req.method,
          bucket: req.bucket,
          key: req.key,
          contentType: req.contentType,
          exp,
        },
        options.signingSecret
      );

      const routePath =
        req.method === "PUT"
          ? "/api/storage/upload"
          : "/api/storage/download";
      const url = new URL(`${base}${routePath}`);
      url.searchParams.set("token", token);
      return url.toString();
    },
  };
}

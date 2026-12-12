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

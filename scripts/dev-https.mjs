import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const certPath = path.join(rootDir, "certs", "wireflow-editor.localhost.pem");
const keyPath = path.join(
  rootDir,
  "certs",
  "wireflow-editor.localhost-key.pem"
);

if (!fs.existsSync(certPath) || !fs.existsSync(keyPath)) {
  console.error(
    "Missing clamped editor TLS certificate/key in certs/.\n" +
      "Generate them with:\n" +
      "  mkcert -cert-file certs/wireflow-editor.localhost.pem -key-file certs/wireflow-editor.localhost-key.pem wireflow-editor.localhost"
  );
  process.exit(1);
}

let caCertPath = process.env.NODE_EXTRA_CA_CERTS;
if (!caCertPath) {
  const caRoot = execFileSync("mkcert", ["-CAROOT"], {
    encoding: "utf8",
  }).trim();
  caCertPath = path.join(caRoot, "rootCA.pem");
}

if (!fs.existsSync(caCertPath)) {
  console.error(
    `Missing mkcert rootCA.pem at ${caCertPath}. Run 'mkcert -install' first.`
  );
  process.exit(1);
}

const existingNodeOptions = process.env.NODE_OPTIONS ?? "";
const nodeOptions = existingNodeOptions.includes("--tls-min-v1.3")
  ? existingNodeOptions
  : `${existingNodeOptions} --tls-min-v1.3`.trim();

const port = process.env.PORT ?? "3000";
const host = process.env.HOSTNAME ?? "127.0.0.1";
const nextBin = path.join(
  rootDir,
  "node_modules",
  "next",
  "dist",
  "bin",
  "next"
);

const child = spawn(
  process.execPath,
  [
    nextBin,
    "dev",
    "--turbopack",
    "--hostname",
    host,
    "--port",
    port,
    "--experimental-https",
    "--experimental-https-key",
    keyPath,
    "--experimental-https-cert",
    certPath,
  ],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_EXTRA_CA_CERTS: caCertPath,
      NODE_OPTIONS: nodeOptions,
      APP_BASE_URL:
        process.env.APP_BASE_URL ??
        `https://wireflow-editor.localhost:${port}`,
      KEYCLOAK_ISSUER:
        process.env.KEYCLOAK_ISSUER ??
        "https://auth.wireflow.localhost:8180/realms/wireflow",
      AUTH_COOKIE_SECURE: process.env.AUTH_COOKIE_SECURE ?? "true",
    },
  }
);

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    if (!child.killed) {
      child.kill(sig);
    }
  });
}

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});

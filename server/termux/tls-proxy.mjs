#!/usr/bin/env node
import https from "node:https";
import http from "node:http";
import { readFileSync, existsSync, mkdirSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const S = join(homedir(), "servidor");
const TLS_DIR = process.env.TLS_DIR || join(S, "tls");

let ENV = process.env;
if (process.platform === "win32") {
  try {
    const mod = await import("../../tools/lib/sh-do-git.mjs");
    ENV = mod.comShDoGit(process.env);
  } catch {}
}

export function garantirCertificado(dir = TLS_DIR) {
  mkdirSync(dir, { recursive: true });
  try { chmodSync(dir, 0o700); } catch {}
  const key = join(dir, "key.pem");
  const cert = join(dir, "cert.pem");
  if (!existsSync(key) || !existsSync(cert)) {
    try {
      execFileSync("openssl", [
        "req", "-x509", "-newkey", "rsa:2048", "-nodes",
        "-keyout", key, "-out", cert,
        "-days", "365", "-subj", "/CN=servidor.termux.local"
      ], { env: ENV, stdio: "ignore", timeout: 10000 });
      try { chmodSync(key, 0o600); } catch {}
      try { chmodSync(cert, 0o644); } catch {}
    } catch (err) {
      console.error("[proxy-tls] Erro ao gerar certificado TLS auto-assinado:", err.message);
      throw err;
    }
  }
  return {
    key: readFileSync(key),
    cert: readFileSync(cert),
  };
}

export function createTlsProxy({
  targetHost = "127.0.0.1",
  targetPort = 8080,
  tlsOptions = null,
} = {}) {
  const credentials = tlsOptions || garantirCertificado();
  const server = https.createServer(credentials, (req, res) => {
    const options = {
      hostname: targetHost,
      port: targetPort,
      path: req.url,
      method: req.method,
      headers: {
        ...req.headers,
        "x-forwarded-for": req.socket.remoteAddress,
        "x-forwarded-proto": "https",
        "x-forwarded-host": req.headers.host || "",
      },
    };

    const proxyReq = http.request(options, (proxyRes) => {
      res.writeHead(proxyRes.statusCode, proxyRes.headers);
      proxyRes.pipe(res);
    });

    proxyReq.on("error", (err) => {
      console.error("[proxy-tls] Erro de conexao com backend 127.0.0.1:", err.message);
      if (!res.headersSent) {
        res.writeHead(502, { "Content-Type": "text/plain" });
        res.end("Bad Gateway - Servidor interno indisponivel\n");
      }
    });

    req.pipe(proxyReq);
  });

  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PROXY_PORT) || 8443;
  const host = process.env.PROXY_HOST || "0.0.0.0";
  const targetPort = Number(process.env.TARGET_PORT) || 8080;
  const app = createTlsProxy({ targetHost: "127.0.0.1", targetPort });
  app.listen(port, host, () => {
    console.log(`[proxy-tls] ouvindo em https://${host}:${port} -> 127.0.0.1:${targetPort}`);
  });
}

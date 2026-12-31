import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import https from "node:https";
import { readFileSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createTlsProxy, garantirCertificado as gerarCertificado } from "../tls-proxy.mjs";

// T148: caminhos pela raiz do repositório (não pelo cwd), igual no PC e na cópia temporária do aparelho
const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const doRepo = (caminho) => readFileSync(join(RAIZ, caminho), "utf8");

// sem o binário openssl o erro cru é "spawnSync openssl ENOENT"; aqui ele diz o que falta (no Termux: pkg install openssl-tool)
function garantirCertificado(dir) {
  try {
    return gerarCertificado(dir);
  } catch (e) {
    if (e.code === "ENOENT") throw new Error(`openssl não encontrado no PATH (Termux: pkg install openssl-tool): ${e.message}`);
    throw e;
  }
}

test("T115: loopback enforcement — run scripts definem HOST e AGENTOPS_HOST como 127.0.0.1", () => {
  const serverBoxRun = doRepo("server/termux/sv/server-box/run");
  assert.match(serverBoxRun, /export HOST="127\.0\.0\.1"/);
  
  const agentopsRun = doRepo("server/termux/sv/agentops/run");
  assert.match(agentopsRun, /export AGENTOPS_HOST="127\.0\.0\.1"/);
});

test("T115: setup.sh registra o serviço proxy na lista de serviços gerenciados", () => {
  const setupSh = doRepo("server/termux/setup.sh");
  assert.match(setupSh, /for s in .*proxy/);
});

test("T115: geração segura de certificados TLS com chave em diretório restrito", () => {
  const dir = mkdtempSync(join(tmpdir(), "tls-test-"));
  try {
    const creds = garantirCertificado(dir);
    assert.ok(creds.key.length > 0, "chave TLS vazia");
    assert.ok(creds.cert.length > 0, "certificado TLS vazio");
    assert.ok(existsSync(join(dir, "key.pem")));
    assert.ok(existsSync(join(dir, "cert.pem")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("T115: proxy TLS reverso encaminha para backend em 127.0.0.1 e repassa headers", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tls-proxy-test-"));
  const creds = garantirCertificado(dir);

  // Backend simulado em 127.0.0.1
  const backend = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      ok: true,
      forwardedProto: req.headers["x-forwarded-proto"],
      url: req.url,
    }));
  });

  await new Promise(r => backend.listen(0, "127.0.0.1", r));
  const backendPort = backend.address().port;

  // Proxy TLS
  const proxy = createTlsProxy({
    targetHost: "127.0.0.1",
    targetPort: backendPort,
    tlsOptions: creds,
  });

  await new Promise(r => proxy.listen(0, "127.0.0.1", r));
  const proxyPort = proxy.address().port;

  try {
    const response = await new Promise((resolve, reject) => {
      const req = https.request({
        hostname: "127.0.0.1",
        port: proxyPort,
        path: "/api/test",
        method: "GET",
        rejectUnauthorized: false,
      }, (res) => {
        let data = "";
        res.on("data", c => data += c);
        res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(data) }));
      });
      req.on("error", reject);
      req.end();
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.ok, true);
    assert.equal(response.body.forwardedProto, "https");
    assert.equal(response.body.url, "/api/test");
  } finally {
    await new Promise(r => proxy.close(r));
    await new Promise(r => backend.close(r));
    rmSync(dir, { recursive: true, force: true });
  }
});

test("T115: backend em 127.0.0.1 indisponível retorna 502 Bad Gateway", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tls-502-test-"));
  const creds = garantirCertificado(dir);

  const proxy = createTlsProxy({
    targetHost: "127.0.0.1",
    targetPort: 59999, // Porta fechada
    tlsOptions: creds,
  });

  await new Promise(r => proxy.listen(0, "127.0.0.1", r));
  const proxyPort = proxy.address().port;

  try {
    const response = await new Promise((resolve, reject) => {
      const req = https.request({
        hostname: "127.0.0.1",
        port: proxyPort,
        path: "/health",
        method: "GET",
        rejectUnauthorized: false,
      }, (res) => {
        let data = "";
        res.on("data", c => data += c);
        res.on("end", () => resolve({ status: res.statusCode, text: data }));
      });
      req.on("error", reject);
      req.end();
    });

    assert.equal(response.status, 502);
    assert.match(response.text, /Bad Gateway/);
  } finally {
    await new Promise(r => proxy.close(r));
    rmSync(dir, { recursive: true, force: true });
  }
});

test("T115: chaves privadas e certificados estão protegidos no .gitignore", () => {
  const gitignore = doRepo(".gitignore");
  assert.match(gitignore, /\*\.key/);
  assert.match(gitignore, /\*\.pem/);
  assert.match(gitignore, /servidor\/tls\//);
});

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { verificarTexto, verificarPasta, listaNegra } from "../trava.mjs";

// T152: a trava da exportação pública. Os valores "reais" abaixo são montados por concatenação
// para que este próprio arquivo passe na trava quando for exportado.
// Rodar com: node --test tools/publicar/test/trava.test.mjs
const TRAVA = fileURLToPath(new URL("../trava.mjs", import.meta.url));
const tipos = texto => verificarTexto(texto).map(a => a.tipo);

const SERIAL = "R" + "ZCX123ABCD";
const IP_CASA = "192." + "168.1.50";
const IP_10 = "10." + "0.0.7";
const UID = "u0_" + "a123";
const HASH = "SHA256:" + "Zm9vYmFyMTIzZmljdGljaW9OYW9Fc3RhRW1OZW5odW0";
const EMAIL = "fulano" + "@" + "gmail.com";

test("serial de aparelho estilo Samsung é achado", () => {
  assert.deepEqual(tipos(`"serial": "${SERIAL}"`), ["serial"]);
});

test("palavra maiúscula de 11 letras sem dígito não é serial", () => {
  assert.deepEqual(tipos("RESTRICTION e RECOVERYOFF e REPOSITORYS"), []);
});

test("sequência só de dígitos depois do R não é serial", () => {
  assert.deepEqual(tipos("R1234567890"), []);
});

test("serial colado em palavra maior não é achado", () => {
  assert.deepEqual(tipos("X" + SERIAL + "Y"), []);
  assert.deepEqual(tipos(SERIAL + "9"), []);
});

test("IP de LAN 192.168 e 10.x são achados", () => {
  assert.deepEqual(tipos(`ip ${IP_CASA} e ${IP_10}`), ["ip", "ip"]);
});

test("IPs de documentação passam", () => {
  assert.deepEqual(tipos("192.0.2.10 198.51.100.4 203.0.113.9"), []);
});

test("versão com 10. no meio não é IP", () => {
  assert.deepEqual(tipos("Windows 10.0.26300 e v1.10.0.3.2 e v10.0.0.7.1"), []);
});

test("usuário Termux com três dígitos é achado; u0_aXXX passa", () => {
  assert.deepEqual(tipos(`${UID} e u0_aXXX`), ["usuario_termux"]);
});

test("caminho de usuário do Windows e do Git Bash é achado", () => {
  assert.deepEqual(tipos(String.raw`C:\Users` + String.raw`\Fulano\x`), ["caminho_usuario"]);
  assert.deepEqual(tipos(String.raw`C:\\Users` + String.raw`\\Fulano\\x`), ["caminho_usuario"]);
  assert.deepEqual(tipos("C:/Users/" + "Fulano/x"), ["caminho_usuario"]);
  assert.deepEqual(tipos("/c/Users/" + "Fulano/x"), ["caminho_usuario"]);
});

test("caminho de usuário com placeholder passa", () => {
  assert.deepEqual(tipos(String.raw`C:\Users\<nome>\x %USERPROFILE% C:\Users\%USERNAME%\x /c/Users/$USER/x C:\Users\Public`), []);
});

test("SHA256 com hash real é achado; placeholder passa", () => {
  assert.deepEqual(tipos(`${HASH} e SHA256:<preencher> e SHA256:<preencher_com_o_hash_do_aparelho>`), ["host_key"]);
});

test("e-mail real é achado; .invalid, example, exemplo e noreply passam", () => {
  assert.deepEqual(tipos(EMAIL), ["email"]);
  assert.deepEqual(tipos("a@b.invalid x@example.com y@exemplo.com.br noreply@anthropic.com 1+z@users.noreply.github.com"), []);
});

test("achado traz o número da linha", () => {
  const achados = verificarTexto(`linha 1\nlinha 2 ${IP_CASA}\n`);
  assert.equal(achados.length, 1);
  assert.equal(achados[0].linha, 2);
});

function pastaFixture() {
  const p = mkdtempSync(join(tmpdir(), "trava-"));
  mkdirSync(join(p, "test"));
  mkdirSync(join(p, "exemplos"));
  writeFileSync(join(p, "limpo.md"), "IP 192.0.2.10\n");
  return p;
}

test("pasta limpa não tem achados", () => {
  assert.deepEqual(verificarPasta(pastaFixture()), []);
});

test("test/ e fixtures/ aceitam IP privado, usuário Termux e caminho fictício (o código testa rede local); serial, host key e e-mail não", () => {
  const p = pastaFixture();
  mkdirSync(join(p, "src", "fixtures"), { recursive: true });
  writeFileSync(join(p, "test", "a.test.mjs"), `const ip = "${IP_CASA}"; const u = "u0_a123"; const c = "C:/Users/x/proj";\nconst s = "${SERIAL}";\n`);
  writeFileSync(join(p, "src", "fixtures", "f.txt"), `inet ${IP_CASA}\n`);
  writeFileSync(join(p, "exemplos", "x.json"), `{"serial": "${SERIAL}", "ip": "${IP_CASA}"}\n`);
  writeFileSync(join(p, "codigo.mjs"), `// exemplo ${IP_CASA}\n`);
  const achados = verificarPasta(p).map(a => `${a.arquivo}:${a.linha}:${a.tipo}`).sort();
  assert.deepEqual(achados, ["codigo.mjs:1:ip", "exemplos/x.json:1:ip", "exemplos/x.json:1:serial", "test/a.test.mjs:2:serial"]);
});

test("binário entra como achado (não dá para verificar)", () => {
  const p = pastaFixture();
  writeFileSync(join(p, "img.bin"), Buffer.from([0x89, 0x50, 0x00, 0x01]));
  assert.deepEqual(verificarPasta(p).map(a => a.tipo), ["binario"]);
});

test("CLI: código 0 em pasta limpa e 1 com arquivo:linha na saída", () => {
  const p = pastaFixture();
  assert.equal(spawnSync(process.execPath, [TRAVA, p]).status, 0);
  writeFileSync(join(p, "sujo.txt"), `x\n${UID}\n`);
  const r = spawnSync(process.execPath, [TRAVA, p], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stdout + r.stderr, /sujo\.txt:2/);
});

test("CLI: sem pasta ou com pasta que não existe é erro claro", () => {
  const r = spawnSync(process.execPath, [TRAVA], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /uso/i);
  const r2 = spawnSync(process.execPath, [TRAVA, join(tmpdir(), "nao-existe-trava-xyz")], { encoding: "utf8" });
  assert.equal(r2.status, 2);
  assert.match(r2.stderr, /não existe/);
});

// ---- rodada 2 (A1-A4) ----
const tiposEm = (texto, arquivo) => verificarTexto(texto, arquivo).map(a => a.tipo);
const IP_172 = "172." + "20.3.4";
const IP_CGNAT = "100." + "100.7.8";
const IPV6 = "2804" + ":14c:5b80:8a1f::1";
const TSNET = "meu-pc.tail1234.ts" + ".net";
// blob de chave pública montado em pedaços (a trava barra chave inteira em qualquer pasta)
const BLOB = "AAAAC3NzaC1lZDI1NTE5" + "AAAAIKja5F/PrLZjHUj0v9gvLoRmf2jmgZ2ykKa5bSBGqQei";

test("A4: 172.16/12 e 100.64/10 são achados fora de teste; vizinhos fora da faixa passam", () => {
  assert.deepEqual(tipos(`${IP_172} ${IP_CGNAT} 172.16.0.1 172.31.255.1 100.64.0.1 100.127.0.1`), Array(6).fill("ip"));
  assert.deepEqual(tipos("172.15.0.1 172.32.0.1 100.63.0.1 100.128.0.1"), []);
  assert.deepEqual(tiposEm(`ip ${IP_172} ${IP_CGNAT}`, "x/test/a.test.mjs"), []);
});

test("A4: IPv6 global é achado em qualquer pasta; documentação, link-local e loopback passam", () => {
  assert.deepEqual(tipos(`inet6 ${IPV6}/64`), ["ipv6"]);
  assert.deepEqual(tiposEm(`inet6 ${IPV6}/64`, "x/fixtures/f.txt"), ["ipv6"]);
  assert.deepEqual(tipos("2001" + ":4860:4860::8888 3a00" + ":1:2::1"), ["ipv6", "ipv6"]);
  assert.deepEqual(tipos("2001:db8::1 2001:0db8:1::2 fe80::1 ::1 12:30:45 3000:3000"), []);
});

test("A4: hostname *.ts.net é achado em qualquer pasta; placeholder passa", () => {
  assert.deepEqual(tiposEm(`ssh ${TSNET}`, "x/test/a.test.mjs"), ["ts_net"]);
  assert.deepEqual(tipos("<maquina>.<tailnet>.ts.net"), []);
});

test("A4: /Users/<nome> e Users\<nome> sem drive são achados em qualquer pasta; genérico e placeholder passam", () => {
  assert.deepEqual(tiposEm("/Users/" + "fulano/x", "x/test/a.test.mjs"), ["caminho_usuario"]);
  assert.deepEqual(tipos(String.raw`Users` + String.raw`\fulano\x`), ["caminho_usuario"]);
  assert.deepEqual(tipos(String.raw`/Users/<nome>/x Users\Public Users\%USERNAME% /Users/$USER`), []);
  assert.deepEqual(tiposEm("C:/Users/" + "x/proj e /c/Users/" + "x/a", "x/test/a.test.mjs"), []);
});

test("A2: chave pública (linha de known_hosts ou blob solto) é achada em qualquer pasta", () => {
  assert.deepEqual(tiposEm(`[h]:8022 ssh-ed25519 ${BLOB}`, "x/test/a.test.mjs"), ["chave_publica"]);
  assert.deepEqual(tiposEm(`const K = "${BLOB}";`, "x/test/a.test.mjs"), ["chave_publica"]);
  assert.deepEqual(tipos("ssh-rsa " + "AAAAB3NzaC1yc2EAAAADAQABAAABAQ"), ["chave_publica"]);
});

test("A2: a marca trava:chave-descartavel na mesma linha libera a chave, e só a chave", () => {
  assert.deepEqual(tiposEm(`const K = "${BLOB}"; // trava:chave-descartavel`, "x/test/a.test.mjs"), []);
  assert.deepEqual(tipos(`const K = "${BLOB}"; const s = "${SERIAL}"; // trava:chave-descartavel`), ["serial"]);
  assert.deepEqual(tipos(`// trava:chave-descartavel\nconst K = "${BLOB}";`), ["chave_publica"]);
  assert.deepEqual(tipos(`const K = "${BLOB}"; // trava: chave real`), ["chave_publica"]);
});

function origemFixture(perfis) {
  const raiz = mkdtempSync(join(tmpdir(), "trava-origem-"));
  mkdirSync(join(raiz, "profiles", "exemplos"), { recursive: true });
  for (const [nome, txt] of Object.entries(perfis)) writeFileSync(join(raiz, "profiles", nome), txt);
  return raiz;
}
const SERIAL_PERFIL = "Q" + "Z9XK2LM7";
const IP_PERFIL = "192." + "168.77.31";
const USER_PERFIL = "u0_" + "a777";
const HASH_PERFIL = "Rm9vYmFyRmljdGljaW9QZXJmaWxEZVRlc3RlMDAx" + "AbC";
const HOST_PERFIL = "casa" + ".lan";
const PERFIL_REAL = JSON.stringify({ id: "real", serial: SERIAL_PERFIL, network: { ip: IP_PERFIL, ssh_user: USER_PERFIL,
  ssh_hostkey_sha256: `SHA256:${HASH_PERFIL}` }, deploy: { remote: `ssh://${USER_PERFIL}@${HOST_PERFIL}:8022/~/srv` } });

test("A3: listaNegra lê os perfis da origem (serial, ip, usuário, host key, deploy.remote e o host dele)", () => {
  const raiz = origemFixture({ "real.json": PERFIL_REAL, "vazio.json": JSON.stringify({ serial: null, network: { ip: "" } }) });
  writeFileSync(join(raiz, "profiles", "exemplos", "e.json"), JSON.stringify({ serial: "EXEMPLO-NAO-ENTRA" }));
  const valores = listaNegra(raiz).map(v => v.valor).sort();
  assert.deepEqual(valores, [`SHA256:${HASH_PERFIL}`, HASH_PERFIL, IP_PERFIL, SERIAL_PERFIL, HOST_PERFIL,
    `ssh://${USER_PERFIL}@${HOST_PERFIL}:8022/~/srv`, USER_PERFIL].sort());
});

test("A3: valores da lista negra são achados em qualquer pasta, inclusive test/ e fixtures/", () => {
  const negra = listaNegra(origemFixture({ "real.json": PERFIL_REAL }));
  for (const arq of ["x/test/a.test.mjs", "x/fixtures/f.txt", "codigo.mjs"]) {
    const achados = verificarTexto(`a ${IP_PERFIL} b ${USER_PERFIL} c ${SERIAL_PERFIL} d ${HASH_PERFIL} e ${HOST_PERFIL}`, arq, negra);
    assert.equal(achados.filter(a => a.tipo === "perfil").length, 5, arq);
  }
});

test("A3: valor da lista negra colado em CIDR, porta, aspas ou @ é achado", () => {
  const negra = listaNegra(origemFixture({ "real.json": PERFIL_REAL }));
  const texto = `inet ${IP_PERFIL}/24
${IP_PERFIL}:8022
"${USER_PERFIL}@${IP_PERFIL}"
/${HASH_PERFIL}/`;
  assert.deepEqual(verificarTexto(texto, "x/fixtures/f.txt", negra).map(a => a.linha), [1, 2, 3, 3, 4]);
});

test("A3: lista negra respeita fronteira (IP vizinho e prefixo não são achados)", () => {
  const negra = listaNegra(origemFixture({ "real.json": PERFIL_REAL }));
  const vizinhos = `${IP_PERFIL}0 ${IP_PERFIL}.5 1${IP_PERFIL} ${USER_PERFIL}7 X${SERIAL_PERFIL}`;
  assert.deepEqual(verificarTexto(vizinhos, "x/test/a.test.mjs", negra), []);
});

test("A3: perfil com JSON inválido é erro claro; sem profiles/ a lista é vazia", () => {
  assert.throws(() => listaNegra(origemFixture({ "ruim.json": "{ nao e json" })), /ruim\.json/);
  assert.deepEqual(listaNegra(mkdtempSync(join(tmpdir(), "trava-sem-perfis-"))), []);
});

test("A3: CLI usa os perfis de --origem", () => {
  const origem = origemFixture({ "real.json": PERFIL_REAL });
  const p = pastaFixture();
  writeFileSync(join(p, "test", "b.test.mjs"), `const ip = "${IP_PERFIL}";\n`);
  assert.equal(spawnSync(process.execPath, [TRAVA, p, "--origem", mkdtempSync(join(tmpdir(), "trava-vazia-"))]).status, 0);
  const r = spawnSync(process.execPath, [TRAVA, p, "--origem", origem], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /test\/b\.test\.mjs:1: perfil/);
});

test("A1: o próprio trava.mjs passa na trava", () => {
  const fonte = readFileSync(TRAVA, "utf8");
  assert.deepEqual(verificarTexto(fonte, "tools/publicar/trava.mjs"), []);
});

test("N2: a marca trava:chave-descartavel não libera a host key de um perfil real (impressão SHA256 do blob)", async () => {
  const { createHash } = await import("node:crypto");
  const impressao = createHash("sha256").update(Buffer.from(BLOB, "base64")).digest("base64").replace(/=+$/, "");
  const perfil = JSON.stringify({ id: "real", network: { ssh_hostkey_sha256: `SHA256:${impressao}` } });
  const negra = listaNegra(origemFixture({ "real.json": perfil }));
  const achados = verificarTexto(`const K = "ssh-ed25519 ${BLOB}"; // trava:chave-descartavel`, "x/test/a.test.mjs", negra);
  assert.deepEqual(achados.map(a => a.tipo), ["perfil"]);
  // sem perfil com essa impressão, a marca continua liberando a chave descartável
  assert.deepEqual(verificarTexto(`const K = "ssh-ed25519 ${BLOB}"; // trava:chave-descartavel`, "x/test/a.test.mjs", []), []);
});

test("data/hora com dois-pontos não é IPv6 e clone git@forja não é e-mail (falsos positivos da revisão)", () => {
  assert.deepEqual(tipos("DateTimeOriginal 2024:12:02 10:30:00 e 2359:59:59"), []);
  assert.deepEqual(tipos("git clone git@github.com:org/repo.git ou git@gitlab.com:x/y.git"), []);
  // IPv6 global de verdade e e-mail de pessoa continuam achados
  assert.deepEqual(tipos("28" + "04:14c:8786:9f00::1"), ["ipv6"]);
  assert.deepEqual(tipos("fulano" + "@" + "gmail.com"), ["email"]);
});

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { casaGlob, selecionar, validarDestino, exportar, lerLista } from "../exportar.mjs";

// T152: exportador público por lista branca. Fixture = repositório git temporário com um commit (o exportador lê o HEAD).
// Rodar com: node --test tools/publicar/test/exportar.test.mjs
const EXPORTAR = fileURLToPath(new URL("../exportar.mjs", import.meta.url));
const LISTA = lerLista();
const IP_CASA = "192." + "168.1.50";

const GIT_ID = ["-c", "user.name=teste", "-c", "user.email=teste@example.invalid", "-c", "commit.gpgsign=false"];
function repoFixture(arquivos, naoRastreados = {}, soNoIndice = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "exp-repo-"));
  execFileSync("git", ["init", "-q"], { cwd: raiz });
  const escrever = obj => {
    for (const [rel, txt] of Object.entries(obj)) {
      mkdirSync(dirname(join(raiz, rel)), { recursive: true });
      writeFileSync(join(raiz, rel), txt);
    }
  };
  escrever(arquivos);
  execFileSync("git", ["add", "--", ...Object.keys(arquivos)], { cwd: raiz });
  execFileSync("git", [...GIT_ID, "commit", "-q", "--no-verify", "-m", "fixture"], { cwd: raiz });
  escrever(soNoIndice);
  if (Object.keys(soNoIndice).length) execFileSync("git", ["add", "--", ...Object.keys(soNoIndice)], { cwd: raiz });
  escrever(naoRastreados);
  return raiz;
}
const destinoNovo = () => join(mkdtempSync(join(tmpdir(), "exp-dest-")), "publico");

test("glob: * não atravessa pasta, ** atravessa e o ponto é literal", () => {
  assert.equal(casaGlob("*.bat", "A.bat"), true);
  assert.equal(casaGlob("*.bat", "sub/A.bat"), false);
  assert.equal(casaGlob("tools/**", "tools/a/b/c.mjs"), true);
  assert.equal(casaGlob("README.md", "READMEXmd"), false);
  assert.equal(casaGlob("README.md", "x/README.md"), false);
  assert.equal(casaGlob("GEMINI*.md", "GEMINI_IDE.md"), true);
  assert.equal(casaGlob("**/CLAUDE.md", "CLAUDE.md"), true);
  assert.equal(casaGlob("**/CLAUDE.md", "a/b/CLAUDE.md"), true);
});

test("lista branca: leva produto e deixa de fora área de trabalho e perfis reais", () => {
  const entra = ["README.md", "CONECTAR_SSH.bat", "ESPELHAR_TELA.bat", "INSTALAR_SERVIDOR.bat", "PAINEL_CENTRAL.bat", "profiles/_template.json", "profiles/schema.json", "profiles/exemplos/generico.json",
    "server/termux/a.sh", "server/agentops/b.mjs", "server/discovery/c.mjs", "server/README.md", "tools/common.ps1",
    "tools/connect/connect.ps1", "tools/server/deploy.ps1", "tools/lib/a.mjs", "tools/install/preflight.mjs", "tools/diag/diag.mjs",
    "tools/worker/worker.mjs", "tools/publicar/exportar.mjs", "docs/OPERATIONS.md", "docs/ARCHITECTURE.md", "docs/SECURITY_MODEL.md",
    "docs/NETWORK_DNS_FILES.md", "docs/DISASTER_RECOVERY.md", "docs/INSTALAR.md"];
  const fica = ["profiles/a15.json", "profiles/oppo_a78.json", "tools/connect/legacy/x.ps1", "tools/debug/avulsos/y.ps1",
    "tools/qa/escopo.mjs", "tools/rescue/z.ps1", ".collab/TASKS.md", ".agents/a.md", ".claude/rules/projeto.md",
    "docs/LOG.md", "docs/log/2026.md", "docs/qa/T1.md", "docs/audit/a.md", "docs/engineering/e.md", "docs/COLABORACAO.md",
    "reports/r.md", "backups/b.bin", "assets/i.png", "GEMINI.md", "GEMINI_IDE.md", "CLAUDE.md", "AGENTS.md",
    "server/panel/server-box/a.mjs", "sub/X.bat", "tools/x/CLAUDE.md", "PAINEL.bat", "OTIMIZAR.bat", "tools/debug/aplicar_tweaks_ocultos.ps1",
    "tools/optimize/OTIMIZAR.bat", "tools/optimize/a.ps1", "tools/collab/c.mjs", "tools/novo/x.mjs", "tools/x.ps1", "tools/connect/CLAUDE.md"];
  assert.deepEqual(selecionar([...entra, ...fica], LISTA), entra);
});

test("lista branca: caminho com .. vindo do git é recusado", () => {
  assert.throws(() => selecionar(["tools/../CLAUDE.md"], LISTA), /\.\./);
});

test("destino dentro do repositório, igual a ele, com .. ou já cheio é recusado", () => {
  const raiz = repoFixture({ "README.md": "x\n" });
  assert.throws(() => validarDestino(join(raiz, "saida"), raiz), /dentro do repositório/);
  assert.throws(() => validarDestino(raiz, raiz), /dentro do repositório/);
  assert.throws(() => validarDestino(raiz.toUpperCase(), raiz), /dentro do repositório/);
  assert.throws(() => validarDestino(join(tmpdir(), "a") + "/../b", raiz), /\.\./);
  const cheio = mkdtempSync(join(tmpdir(), "exp-cheio-"));
  writeFileSync(join(cheio, "f"), "x");
  assert.throws(() => validarDestino(cheio, raiz), /não está vazio/);
  assert.throws(() => validarDestino("", raiz), /--destino/);
});

test("destino que existe vazio ou que não existe é aceito", () => {
  const raiz = repoFixture({ "README.md": "x\n" });
  assert.doesNotThrow(() => validarDestino(mkdtempSync(join(tmpdir(), "exp-vazio-")), raiz));
  assert.doesNotThrow(() => validarDestino(destinoNovo(), raiz));
});

test("exporta só o que está no HEAD e a lista deixa, com o conteúdo do HEAD", () => {
  const raiz = repoFixture(
    { "README.md": "leia\n", "tools/lib/a.mjs": "codigo\n", "tools/qa/q.mjs": "qa\n", "profiles/a15.json": "{}\n", "CLAUDE.md": "c\n" },
    { "tools/lib/nao-rastreado.mjs": "x\n" }, { "tools/lib/so-no-indice.mjs": "y\n" });
  writeFileSync(join(raiz, "tools/lib/a.mjs"), "mudado na arvore\n");
  const destino = destinoNovo();
  const r = exportar({ raiz, destino, lista: LISTA });
  assert.deepEqual(r.arquivos, ["README.md", "tools/lib/a.mjs"]);
  assert.deepEqual(r.achados, []);
  assert.deepEqual(readdirSync(destino).sort(), ["README.md", "tools"]);
  assert.deepEqual(readdirSync(join(destino, "tools/lib")), ["a.mjs"]);
  assert.equal(readFileSync(join(destino, "tools/lib/a.mjs"), "utf8"), "codigo\n");
});

test("a trava roda sobre o HEAD: sujeira só na árvore passa, sujeira no HEAD trava", () => {
  const limpoNoHead = repoFixture({ "README.md": "leia\n" });
  writeFileSync(join(limpoNoHead, "README.md"), `ip ${IP_CASA}\n`);
  assert.deepEqual(exportar({ raiz: limpoNoHead, destino: destinoNovo(), lista: LISTA, dryRun: true }).achados, []);
  const sujoNoHead = repoFixture({ "README.md": `ip ${IP_CASA}\n` });
  writeFileSync(join(sujoNoHead, "README.md"), "leia\n");
  assert.throws(() => exportar({ raiz: sujoNoHead, destino: destinoNovo(), lista: LISTA, dryRun: true }), /trava/);
});

test("a lista negra vem dos perfis da origem e vale em test/", () => {
  const ipPerfil = "192." + "168.77.31";
  const raiz = repoFixture({ "README.md": "leia\n", "profiles/real.json": JSON.stringify({ network: { ip: ipPerfil } }),
    "tools/lib/test/a.test.mjs": `const ip = "${ipPerfil}";\n` });
  assert.throws(() => exportar({ raiz, destino: destinoNovo(), lista: LISTA, dryRun: true }), err => {
    assert.deepEqual(err.achados.map(a => `${a.arquivo}:${a.linha}:${a.tipo}`), ["tools/lib/test/a.test.mjs:1:perfil"]);
    return true;
  });
});

test("repositório sem commit é erro claro", () => {
  const raiz = mkdtempSync(join(tmpdir(), "exp-sem-commit-"));
  execFileSync("git", ["init", "-q"], { cwd: raiz });
  assert.throws(() => exportar({ raiz, destino: destinoNovo(), lista: LISTA, dryRun: true }), /HEAD/);
});

test("dry-run lista e verifica, mas não cria nada", () => {
  const raiz = repoFixture({ "README.md": "leia\n" });
  const destino = destinoNovo();
  const r = exportar({ raiz, destino, lista: LISTA, dryRun: true });
  assert.deepEqual(r.arquivos, ["README.md"]);
  assert.equal(existsSync(destino), false);
});

test("trava acha dado pessoal em arquivo exportado: falha e não copia nada", () => {
  const raiz = repoFixture({ "README.md": "leia\n", "tools/lib/a.mjs": `x\nconst ip = "${IP_CASA}";\n` });
  const destino = destinoNovo();
  assert.throws(() => exportar({ raiz, destino, lista: LISTA }), err => {
    assert.match(err.message, /trava/);
    assert.deepEqual(err.achados.map(a => `${a.arquivo}:${a.linha}:${a.tipo}`), ["tools/lib/a.mjs:2:ip"]);
    return true;
  });
  assert.equal(existsSync(destino), false);
});

test("dado pessoal em arquivo que não é exportado não trava", () => {
  const raiz = repoFixture({ "README.md": "leia\n", "docs/LOG.md": `ip ${IP_CASA}\n` });
  assert.deepEqual(exportar({ raiz, destino: destinoNovo(), lista: LISTA, dryRun: true }).achados, []);
});

test("CLI: sem --destino é erro de uso; com destino limpo exporta; com achado sai 1 e mostra arquivo:linha", () => {
  const raiz = repoFixture({ "README.md": "leia\n" });
  const semDestino = spawnSync(process.execPath, [EXPORTAR, "--raiz", raiz], { encoding: "utf8" });
  assert.equal(semDestino.status, 2);
  assert.match(semDestino.stderr, /--destino/);
  const destino = destinoNovo();
  const ok = spawnSync(process.execPath, [EXPORTAR, "--raiz", raiz, "--destino", destino], { encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(existsSync(join(destino, "README.md")), true);
  const sujo = repoFixture({ "README.md": `a\nb\n${IP_CASA}\n` });
  const r = spawnSync(process.execPath, [EXPORTAR, "--raiz", sujo, "--destino", destinoNovo(), "--dry-run"], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stdout + r.stderr, /README\.md:3/);
});

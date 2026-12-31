// Guarda a organização do repositório. As regras estão em docs/engineering/REPOSITORY_STRUCTURE.md.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { listarRastreados, lerLista, selecionar } from "../../publicar/exportar.mjs";

const RAIZ = fileURLToPath(new URL("../../../", import.meta.url));
const arquivos = listarRastreados(RAIZ);
const RAIZ_ACEITA = new Set([".editorconfig", ".gitattributes", ".github", ".gitignore", "CHANGELOG.md", "CONECTAR_SSH.bat", "CONTRIBUTING.md",
  "ESPELHAR_TELA.bat", "INSTALAR_SERVIDOR.bat", "PAINEL_CENTRAL.bat", "README.md", "SECURITY.md", "docs", "profiles", "server", "tools"]);

test("raiz: só o que é do repositório inteiro", () => {
  const sobra = [...new Set(arquivos.map(f => f.split("/")[0]))].filter(n => !RAIZ_ACEITA.has(n));
  assert.deepEqual(sobra, []);
});

test("pastas de server/ e tools/ estão descritas na página de estrutura", () => {
  const texto = readFileSync(join(RAIZ, "docs/engineering/REPOSITORY_STRUCTURE.md"), "utf8");
  const pastas = new Set(arquivos.filter(f => /^(server|tools)\/[^/]+\//.test(f)).map(f => f.split("/").slice(0, 2).join("/") + "/"));
  assert.deepEqual([...pastas].filter(p => !texto.includes(p)), []);
});

// Só no PC, e com alternativa se o arquivo faltar: o celular recebe server/ sem tools/.
const SO_NO_PC = ["server/discovery/detect.mjs > tools/lib/achar-aparelho.mjs", "server/termux/tls-proxy.mjs > tools/lib/sh-do-git.mjs"];
const LINHAS = 450;

const codigo = arquivos.filter(f => f.endsWith(".mjs") && !f.includes("/test/"));
const imports = codigo.flatMap(de => [...readFileSync(join(RAIZ, de), "utf8").matchAll(/(from\s+|import\s*\(\s*|import\s+)["'](\.[^"']+)["']/g)]
  .map(([, forma, alvo]) => ({ de, para: posix.join(posix.dirname(de), alvo), dinamico: forma.includes("(") })));
const pasta = f => f.split("/").slice(0, 2).join("/");

test("server/ funciona sem tools/: só os dois casos conhecidos, e nunca na partida", () => {
  const sobem = imports.filter(i => i.de.startsWith("server/") && i.para.startsWith("tools/"));
  assert.deepEqual(sobem.filter(i => !i.dinamico), []);
  assert.deepEqual(sobem.map(i => `${i.de} > ${i.para}`).sort(), SO_NO_PC);
});

test("uma pasta de tools/ não importa de outra: o que é comum mora em tools/lib/", () => {
  const cruzam = imports.filter(i => i.de.startsWith("tools/") && i.para.startsWith("tools/") && pasta(i.para) !== "tools/lib" && pasta(i.de) !== pasta(i.para));
  assert.deepEqual(cruzam, []);
});

test("nenhum arquivo importa em círculo", () => {
  const falta = new Map(codigo.map(f => [f, imports.filter(i => i.de === f).map(i => i.para)]));
  for (let andou = true; andou;) {
    andou = false;
    for (const [f, usa] of falta) if (!usa.some(u => falta.has(u))) { falta.delete(f); andou = true; }
  }
  assert.deepEqual([...falta.keys()], []);
});

test(`código com até ${LINHAS} linhas: passou disso, divida por assunto`, () => {
  assert.deepEqual(codigo.filter(f => readFileSync(join(RAIZ, f), "utf8").split("\n").length > LINHAS), []);
});

test("teste mora em test/", () => {
  assert.deepEqual(arquivos.filter(f => f.endsWith(".test.mjs") && !f.includes("/test/")), []);
});

test("documentos: nenhum link quebrado", () => {
  const quebrados = [];
  for (const f of arquivos.filter(f => f.endsWith(".md"))) {
    for (const [, alvo] of readFileSync(join(RAIZ, f), "utf8").matchAll(/\]\(([^)#\s]+)/g)) {
      if (!/^([a-z]+:|\/)/.test(alvo) && !existsSync(join(RAIZ, dirname(f), alvo))) quebrados.push(`${f}: ${alvo}`);
    }
  }
  assert.deepEqual(quebrados, []);
});

test("todo arquivo público está na lista da exportação", () => {
  const dentro = new Set(selecionar(arquivos, lerLista()));
  assert.deepEqual(arquivos.filter(f => !dentro.has(f)), []);
});

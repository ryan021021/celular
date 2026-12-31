// Guarda a organização do repositório. As regras estão em docs/engineering/REPOSITORY_STRUCTURE.md.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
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

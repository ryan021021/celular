import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { selecionar, lerLista, listarRastreados } from "../exportar.mjs";
import { verificarArquivos, listaNegra, formatar } from "../trava.mjs";

// T152 (A1): portão da exportação pública. Roda a seleção e a trava sobre o repositório real
// (arquivos rastreados, conteúdo da árvore de trabalho = o que vai para o próximo commit),
// com a lista negra dos perfis reais. Tem de dar zero achados.
// Rodar com: node --test tools/publicar/test/portao.test.mjs
const RAIZ = fileURLToPath(new URL("../../../", import.meta.url));
const temPerfis = listarRastreados(RAIZ).some(f => /^profiles\/[^_/][^/]*\.json$/.test(f) && f !== "profiles/schema.json");

test("portão: a seleção do repositório real passa na trava sem nenhum achado", () => {
  const arquivos = selecionar(listarRastreados(RAIZ), lerLista());
  assert.ok(arquivos.length > 50, `seleção pequena demais: ${arquivos.length}`);
  const achados = verificarArquivos(RAIZ, arquivos, { negra: listaNegra(RAIZ) });
  assert.deepEqual(achados.map(formatar), []);
});

test("portão: a lista negra dos perfis reais não está vazia (senão o portão não prova nada)", { skip: !temPerfis && "sem perfil de aparelho: é o repositório público" }, () => {
  assert.ok(listaNegra(RAIZ).length > 0);
});

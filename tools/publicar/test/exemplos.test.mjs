import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { verificarPasta } from "../trava.mjs";

// T152: perfis de exemplo que vão para o público (profiles/exemplos/). Válidos no schema e só com
// valores de documentação. Validação própria (tools/qa não é exportado).
// Rodar com: node --test tools/publicar/test/exemplos.test.mjs
const PERFIS = fileURLToPath(new URL("../../../profiles/", import.meta.url));
const PASTA = join(PERFIS, "exemplos");
const SCHEMA = JSON.parse(readFileSync(join(PERFIS, "schema.json"), "utf8"));
const arquivos = readdirSync(PASTA).filter(n => n.endsWith(".json")).sort();
const ler = nome => JSON.parse(readFileSync(join(PASTA, nome), "utf8"));

const tipoDe = v => (v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v);
function errosSchema(valor, schema, caminho = "") {
  const tipos = [].concat(schema.type ?? []);
  if (tipos.length && !tipos.includes(tipoDe(valor))) return [`${caminho || "/"}: tipo ${tipoDe(valor)}`];
  if (schema.pattern && !new RegExp(schema.pattern).test(valor)) return [`${caminho}: não casa ${schema.pattern}`];
  if (schema.minLength && valor.length < schema.minLength) return [`${caminho}: vazio`];
  const faltam = (schema.required ?? []).filter(k => !(k in valor)).map(k => `${caminho}/${k}: falta`);
  const filhos = Object.entries(schema.properties ?? {}).filter(([k]) => valor[k] !== undefined)
    .flatMap(([k, s]) => errosSchema(valor[k], s, `${caminho}/${k}`));
  return [...faltam, ...filhos];
}

test("há dois perfis de exemplo e o nome do arquivo é o id", () => {
  assert.deepEqual(arquivos, ["generico.json", "samsung_a15.json"]);
  for (const nome of arquivos) assert.equal(`${ler(nome).id}.json`, nome);
});

for (const nome of arquivos) {
  test(`${nome} é válido no profiles/schema.json`, () => {
    assert.deepEqual(errosSchema(ler(nome), SCHEMA), []);
  });

  test(`${nome} só tem valores de documentação`, () => {
    const p = ler(nome);
    assert.equal(p.serial, null);
    assert.equal(p.status, "online_server");
    assert.equal(p.network.ip, "192.0.2.10");
    assert.equal(p.network.ssh_user, "u0_aXXX");
    assert.equal(p.network.ssh_hostkey_sha256, "SHA256:<preencher>");
  });
}

test("a trava não acha nada em profiles/exemplos/", () => {
  assert.deepEqual(verificarPasta(PASTA), []);
});

test("o validador do teste pega perfil quebrado", () => {
  assert.notDeepEqual(errosSchema({ id: "A-15", name: "x", brand: "y" }, SCHEMA), []);
  assert.notDeepEqual(errosSchema({ id: "a", name: "x" }, SCHEMA), []);
  assert.notDeepEqual(errosSchema({ id: "a", name: "x", brand: "y", network: { ssh_port: "8022" } }, SCHEMA), []);
});

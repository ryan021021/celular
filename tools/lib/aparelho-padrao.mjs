// Aparelho padrão (T151): regra única para escolher o perfil quando o usuário não diz qual.
//   1. o aparelho explícito (-Device / --perfil / SERVER_DEVICE) sempre vence;
//   2. sem explícito: o ÚNICO perfil de profiles/ com "status": "online_server".
//   Zero ou mais de um -> erro que pede o aparelho e lista os perfis (nunca chuta).
// A mesma regra em PowerShell está em tools/common.ps1 (Resolve-DeviceId). Só lê arquivos; não fala com aparelho.
//
//   node tools/lib/aparelho-padrao.mjs                    -> imprime o id (para scripts); erro em stderr
//   node tools/lib/aparelho-padrao.mjs --perfil a15       -> valida e devolve o explícito
//   node tools/lib/aparelho-padrao.mjs --pasta <dir>      -> outra pasta de perfis (testes)
//   node tools/lib/aparelho-padrao.mjs --exigir --perfil "$X" -> para quem escreve: sem id é erro (não usa o padrão)
// Código de saída: 0 resolveu · 1 não resolveu · 2 uso errado.
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const STATUS_SERVIDOR = "online_server";
export const PASTA_PADRAO = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "profiles");
const ID_VALIDO = /^[a-z0-9_-]{1,32}$/;
const DICA = "informe o aparelho (-Device <id>, --perfil <id> ou SERVER_DEVICE=<id>)";

/** Lê os perfis da pasta (id = nome do arquivo, que é o que os scripts abrem; ignora _template e schema). JSON quebrado é erro com o nome do arquivo. */
function lerPerfis(pastaPerfis) {
  const arquivos = readdirSync(pastaPerfis).filter(n => n.endsWith(".json") && !n.startsWith("_") && n !== "schema.json").sort();
  return arquivos.map(nome => {
    let p;
    try { p = JSON.parse(readFileSync(join(pastaPerfis, nome), "utf8")); }
    catch (e) { throw new Error(`perfil ${nome} com JSON inválido: ${e.message}`); }
    return { id: nome.replace(/\.json$/, ""), status: String(p.status ?? "") };
  });
}

/** Lista legível dos perfis da pasta, para as mensagens de erro. */
function listar(perfis) {
  return perfis.map(p => `${p.id} (${p.status || "sem status"})`).join(", ") || "nenhum";
}

/**
 * Devolve o id do aparelho a usar ou lança erro claro.
 * exigirExplicito: para quem ESCREVE no aparelho ou no servidor (T151, revisão de segurança): sem id explícito é erro,
 * mesmo havendo um único online_server (hoje ele é o celular pessoal do dono).
 */
export function resolverAparelho({ explicito = "", pastaPerfis = PASTA_PADRAO, exigirExplicito = false } = {}) {
  const pedido = String(explicito ?? "").trim();
  if (pedido) {
    if (!ID_VALIDO.test(pedido)) throw new Error(`id de aparelho inválido: "${pedido}" (use só a-z, 0-9, _ e -)`);
    return pedido;
  }
  const perfis = lerPerfis(pastaPerfis);
  if (exigirExplicito) throw new Error(`este comando altera o aparelho ou o servidor e o padrão online_server não vale aqui; ${DICA}. Perfis: ${listar(perfis)}`);
  const servidores = perfis.filter(p => p.status === STATUS_SERVIDOR);
  if (servidores.length === 1) return servidores[0].id;
  const motivo = servidores.length === 0 ? `nenhum perfil com status ${STATUS_SERVIDOR}` : `mais de um perfil com status ${STATUS_SERVIDOR}`;
  throw new Error(`${motivo}; ${DICA}. Perfis: ${listar(perfis)}`);
}

function main(argv) {
  const o = { explicito: "", pastaPerfis: PASTA_PADRAO, exigirExplicito: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--perfil") o.explicito = String(argv[++i] ?? "");
    else if (argv[i] === "--exigir") o.exigirExplicito = true;
    else if (argv[i] === "--pasta") o.pastaPerfis = String(argv[++i] ?? "");
    else { console.error(`opção desconhecida: ${argv[i]}`); return 2; }
  }
  try { process.stdout.write(resolverAparelho(o) + "\n"); return 0; }
  catch (e) { console.error(`[aparelho] ${e.message}`); return 1; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));

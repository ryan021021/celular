// tools/publicar/exportar.mjs — Exportação pública por lista branca (T152).
// Pega só os arquivos do commit HEAD (git ls-tree), aplica tools/publicar/lista.json, passa a trava de dados
// pessoais sobre o conteúdo do HEAD (lista negra = profiles/*.json da origem) e grava esse mesmo conteúdo numa pasta
// nova fora do repositório. A árvore de trabalho e o índice não entram. Nunca apaga nem sobrescreve.
// Uso: node tools/publicar/exportar.mjs --destino <pasta> [--dry-run] [--raiz <repo>]
//   código 0 = exportado (ou dry-run limpo), 1 = a trava achou dados, 2 = erro de uso ou de entrada.
import { readFileSync, existsSync, statSync, readdirSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve, relative, isAbsolute, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { verificarArquivos, formatar, listaNegra } from "./trava.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ_PADRAO = resolve(AQUI, "..", "..");
const LISTA_PADRAO = join(AQUI, "lista.json");

const temPontoPonto = p => p.split(/[\\/]/).includes("..");

/** Glob simples: '**' atravessa pastas ('**\/' casa zero ou mais), '*' e '?' não atravessam '/'. */
export function globParaRegex(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (glob.startsWith("**/", i)) { re += "(?:.*/)?"; i += 2; }
    else if (glob.startsWith("**", i)) { re += ".*"; i += 1; }
    else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

export const casaGlob = (glob, caminho) => globParaRegex(glob).test(caminho);

/** Lê e valida a lista branca (borda: arquivo externo). */
export function lerLista(caminho = LISTA_PADRAO) {
  const lista = JSON.parse(readFileSync(caminho, "utf8"));
  for (const chave of ["incluir", "excluir"]) {
    if (!Array.isArray(lista[chave]) || !lista[chave].every(g => typeof g === "string" && g)) {
      throw new Error(`lista branca inválida em ${caminho}: '${chave}' tem de ser uma lista de globs`);
    }
  }
  return lista;
}

/** Os caminhos que entram: casam com algum 'incluir' e com nenhum 'excluir'. */
export function selecionar(arquivos, lista) {
  const incluir = lista.incluir.map(globParaRegex);
  const excluir = lista.excluir.map(globParaRegex);
  return arquivos.filter(rel => {
    if (temPontoPonto(rel)) throw new Error(`caminho com '..' recusado: ${rel}`);
    return incluir.some(re => re.test(rel)) && !excluir.some(re => re.test(rel));
  });
}

/** Recusa destino vazio, com '..', dentro do repositório ou que já exista com conteúdo. */
export function validarDestino(destino, raiz) {
  if (!destino) throw new Error("falta --destino <pasta>");
  if (temPontoPonto(destino)) throw new Error(`destino com '..' recusado: ${destino}`);
  const abs = resolve(destino);
  const rel = relative(resolve(raiz), abs); // no Windows o relative já ignora maiúsculas
  if (!rel.startsWith("..") && !isAbsolute(rel)) {
    throw new Error(`destino dentro do repositório recusado: ${abs}`);
  }
  if (existsSync(abs) && (!statSync(abs).isDirectory() || readdirSync(abs).length > 0)) {
    throw new Error(`destino já existe e não está vazio: ${abs}`);
  }
  return abs;
}

function git(raiz, args, opcoes = {}) {
  try {
    return execFileSync("git", args, { cwd: raiz, stdio: ["pipe", "pipe", "pipe"], maxBuffer: 1 << 30, ...opcoes });
  } catch (err) {
    throw new Error(`git ${args[0]} falhou em ${raiz}: ${(err.stderr || err.message).toString().trim()}`);
  }
}

/** Arquivos rastreados pelo git na raiz (índice; caminhos com '/'). Usado pelo portão sobre a árvore de trabalho. */
export function listarRastreados(raiz) {
  return git(raiz, ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);
}

/** Arquivos do commit HEAD (caminhos com '/'). */
export function listarHead(raiz) {
  return git(raiz, ["ls-tree", "-r", "-z", "--name-only", "HEAD"], { encoding: "utf8" }).split("\0").filter(Boolean);
}

/** Conteúdo no HEAD de cada caminho (Map rel -> Buffer), num processo só (git cat-file --batch). */
export function lerHead(raiz, relativos) {
  if (!relativos.length) return new Map();
  if (relativos.some(r => /[\r\n]/.test(r))) throw new Error("caminho com quebra de linha recusado");
  const saida = git(raiz, ["cat-file", "--batch"], { input: relativos.map(r => `HEAD:${r}\n`).join("") });
  const conteudos = new Map();
  let pos = 0;
  for (const rel of relativos) {
    const fim = saida.indexOf(0x0a, pos);
    const cabecalho = saida.subarray(pos, fim).toString("utf8");
    const m = /^[0-9a-f]+ blob (\d+)$/.exec(cabecalho);
    if (!m) throw new Error(`git cat-file: ${rel} não é um arquivo no HEAD (${cabecalho})`);
    const tamanho = Number(m[1]);
    conteudos.set(rel, saida.subarray(fim + 1, fim + 1 + tamanho));
    pos = fim + 1 + tamanho + 1;
  }
  return conteudos;
}

/** Exporta. Com achados da trava lança erro (err.achados) antes de copiar qualquer coisa. */
export function exportar({ raiz = RAIZ_PADRAO, destino, lista = lerLista(), dryRun = false }) {
  const abs = validarDestino(destino, raiz);
  const arquivos = selecionar(listarHead(raiz), lista);
  const conteudos = lerHead(raiz, arquivos);
  const achados = verificarArquivos(raiz, arquivos, { negra: listaNegra(raiz), ler: rel => conteudos.get(rel) });
  if (achados.length) {
    const err = new Error(`trava: ${achados.length} achado(s) de dados pessoais; nada foi copiado`);
    err.achados = achados;
    throw err;
  }
  if (!dryRun) {
    for (const rel of arquivos) {
      mkdirSync(dirname(join(abs, rel)), { recursive: true });
      writeFileSync(join(abs, rel), conteudos.get(rel), { flag: "wx" });
    }
  }
  return { destino: abs, arquivos, achados };
}

function lerArgs(argv) {
  const args = { dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--dry-run") args.dryRun = true;
    else if (argv[i] === "--destino" || argv[i] === "--raiz") args[argv[i].slice(2)] = argv[++i];
    else throw new Error(`argumento desconhecido: ${argv[i]}`);
  }
  return args;
}

function main(argv) {
  try {
    const args = lerArgs(argv);
    const r = exportar({ raiz: args.raiz ? resolve(args.raiz) : RAIZ_PADRAO, destino: args.destino, dryRun: args.dryRun });
    console.log(`${args.dryRun ? "dry-run: " : ""}${r.arquivos.length} arquivo(s) ${args.dryRun ? "seriam copiados" : "copiados"} para ${r.destino}; trava: nenhum achado`);
    return 0;
  } catch (err) {
    if (err.achados) {
      for (const a of err.achados) console.log(formatar(a));
      console.error(err.message);
      return 1;
    }
    console.error(`exportar: ${err.message}`);
    console.error("uso: node tools/publicar/exportar.mjs --destino <pasta> [--dry-run] [--raiz <repo>]");
    return 2;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}

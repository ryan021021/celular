// tools/publicar/trava.mjs — Trava de dados pessoais da exportação pública (T152).
// Acha serial de aparelho, IP privado, usuário Termux, caminho de usuário, host key, chave pública, IPv6 global,
// hostname *.ts.net, e-mail e os valores reais dos perfis da origem (lista negra dinâmica, profiles/*.json).
// Em test/ e fixtures/ valem IP privado, usuário Termux e caminho de usuário com drive fictícios: o código testa rede
// local (achar-aparelho só aceita 10/8, 172.16/12, 192.168/16). O resto é barrado em qualquer lugar.
// Chave pública de teste descartável é liberada só com a marca "trava:chave-descartavel" na mesma linha.
// Em exemplos/ e no resto, só valores de documentação (192.0.2.x, u0_aXXX, SHA256:<preencher>, .invalid/example/noreply).
// Uso: node tools/publicar/trava.mjs <pasta> [--origem <repo>]   (código 0 = limpo, 1 = achados, 2 = erro de uso)
//   --origem: repositório cujos profiles/*.json formam a lista negra (padrão: o repositório desta trava).
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ_PADRAO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Tipos aceitos dentro de test/ ou fixtures/ (dado fictício de teste, não identifica ninguém). */
const SO_FORA_DE_TESTE = new Set(["ip", "usuario_termux", "caminho_usuario"]);
const ehDeTeste = arquivo => /(^|\/)(test|fixtures)\/|\.test\.[a-z]+$/.test(arquivo.replaceAll("\\", "/"));

const NOMES_GENERICOS = new Set(["public", "default", "all users", "default user"]);
const NOME_USUARIO = "([^\\\\/\\s\"'`<>%$\\{\\}:*?|]+)";
const MARCA_CHAVE = "trava:chave-descartavel";

const REGRAS = [
  // 11 caracteres começando com R, com pelo menos um dígito e uma letra (palavras e números puros passam)
  { tipo: "serial", re: /\bR(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{10}\b/g },
  // 192.168/16, 10/8, 172.16/12 e 100.64/10 (CGNAT do Tailscale), sem pegar o meio de versões (v1.10.0.3.2)
  { tipo: "ip", re: /(?<![\d.])(?:192\.168|10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.\d{1,3}\.\d{1,3}(?!\d|\.\d)/g },
  { tipo: "usuario_termux", re: /\bu0_a\d{3,5}\b/g },
  // <drive>:\Users\<nome>, <drive>:\\Users\\<nome>, <drive>:/Users/<nome> e /<drive>/Users/<nome>; placeholder passa
  { tipo: "caminho_usuario", re: new RegExp(String.raw`(?:\b[A-Za-z]:|(?<![\w.])\/[A-Za-z])(?:\\+|\/)Users(?:\\+|\/)` + NOME_USUARIO, "g"),
    aceitar: m => NOMES_GENERICOS.has(m[1].toLowerCase()) },
  // /Users/<nome> e Users\<nome> sem drive (macOS, caminho relativo); barrado também em teste
  { tipo: "caminho_usuario_sem_drive", re: new RegExp(String.raw`(?<![\w:.\\/])(?:\\+|\/)?Users(?:\\+|\/)` + NOME_USUARIO, "g"),
    aceitar: m => NOMES_GENERICOS.has(m[1].toLowerCase()), relatar: "caminho_usuario" },
  { tipo: "host_key", re: /SHA256:[A-Za-z0-9+/]{20,}/g },
  // chave pública: linha de known_hosts/authorized_keys ou o blob solto (começa com o nome do algoritmo em base64)
  { tipo: "chave_publica", re: /(?:ssh-ed25519|ssh-rsa|ecdsa-sha2-\S+)\s+AAAA[A-Za-z0-9+/]{20,}|(?<![A-Za-z0-9+/])AAAA(?:C3NzaC1lZDI1NTE5|B3NzaC1yc2E|E2VjZHNh)[A-Za-z0-9+/]{16,}/g,
    liberarLinha: linha => linha.includes(MARCA_CHAVE) },
  // IPv6 global (primeiro bloco 2xxx ou 3xxx); o prefixo de documentação 2001:db8 passa
  { tipo: "ipv6", re: /(?<![0-9A-Fa-f:])[23][0-9A-Fa-f]{3}(?::[0-9A-Fa-f]{0,4}){2,7}(?![0-9A-Fa-f:])/g,
    // data/hora (2024:12:02, 2359:59:59) não é IPv6: depois do 1º bloco, só grupos de 1 ou 2 dígitos decimais
    aceitar: m => /^2001:0?db8:/i.test(m[0]) || /^\d{4}(?::\d{1,2})+$/.test(m[0]) },
  { tipo: "ts_net", re: /[\w-]+(?:\.[\w-]+)*\.ts\.net\b/gi },
  { tipo: "email", re: /[A-Za-z0-9._%+-]+@((?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,})/g,
    // git@github.com:org/repo é endereço de clone por SSH, não e-mail de pessoa
    aceitar: m => /\.invalid$/i.test(m[1]) || /example|exemplo/i.test(m[1]) || /noreply/i.test(m[0])
      || (/^git@/.test(m[0]) && /^(github\.com|gitlab\.com|codeberg\.org|bitbucket\.org)$/i.test(m[1])) },
];

/** Blob de chave pública OpenSSH (ed25519, rsa, ecdsa) e a impressão SHA256 dele, no formato do ssh-keygen -lf. */
const BLOB_CHAVE = /(?<![A-Za-z0-9+/])AAAA(?:C3NzaC1lZDI1NTE5|B3NzaC1yc2E|E2VjZHNh)[A-Za-z0-9+/]{16,}={0,2}/g;
const impressaoDoBlob = blob => createHash("sha256").update(Buffer.from(blob, "base64")).digest("base64").replace(/=+$/, "");

const escapar = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const textoValido = v => typeof v === "string" && v.trim() !== "";

/** Lista negra dinâmica: valores reais de <raiz>/profiles/*.json (não entra profiles/exemplos/). */
export function listaNegra(raiz = RAIZ_PADRAO) {
  const pasta = join(raiz, "profiles");
  if (!existsSync(pasta)) return [];
  const valores = [];
  const por = (campo, valor) => { if (textoValido(valor)) valores.push({ campo, valor: valor.trim() }); };
  for (const nome of readdirSync(pasta).filter(n => n.endsWith(".json")).sort()) {
    let p;
    try {
      p = JSON.parse(readFileSync(join(pasta, nome), "utf8"));
    } catch (err) {
      throw new Error(`trava: perfil ilegível em profiles/${nome}: ${err.message}`);
    }
    const net = p?.network ?? {};
    por("serial", p?.serial);
    por("network.ip", net.ip);
    por("network.ssh_user", net.ssh_user);
    por("ssh_hostkey_sha256", net.ssh_hostkey_sha256);
    if (textoValido(net.ssh_hostkey_sha256)) por("ssh_hostkey_sha256", net.ssh_hostkey_sha256.trim().replace(/^SHA256:/, ""));
    const remoto = p?.deploy?.remote;
    por("deploy.remote", remoto);
    if (textoValido(remoto)) {
      const host = /^[a-z][\w+.-]*:\/\/(?:[^@/]*@)?(\[[^\]]+\]|[^:/]+)/i.exec(remoto.trim())?.[1] ?? /^(?:[^@/]*@)?([^:/]+):/.exec(remoto.trim())?.[1];
      por("deploy.remote(host)", host);
    }
  }
  const vistos = new Set();
  return valores.filter(v => !vistos.has(v.valor) && vistos.add(v.valor))
    .map(v => ({ ...v, re: regexDoValor(v) }));
}

/** Hash de host key casa em qualquer lugar (base64 longo é único); o resto exige fronteira (IP vizinho não casa). */
function regexDoValor({ campo, valor }) {
  if (campo === "ssh_hostkey_sha256") return new RegExp(escapar(valor), "g");
  return new RegExp(`(?<![\\w.])${escapar(valor)}(?!\\w|\\.\\d)`, "g");
}

/** Mostra só o começo do valor achado, para o relatório não espalhar o dado. */
const mascarar = s => (s.length <= 6 ? s : s.slice(0, 6) + "…");

/** Achados de um texto: [{ arquivo, linha, tipo, trecho }]. */
export function verificarTexto(texto, arquivo = "", negra = []) {
  const achados = [];
  const deTeste = ehDeTeste(arquivo);
  const impressoes = new Set(negra.filter(v => v.campo === "ssh_hostkey_sha256").map(v => v.valor.replace(/^SHA256:/, "").replace(/=+$/, "")));
  texto.split(/\r?\n/).forEach((conteudo, i) => {
    for (const { tipo, re, aceitar, liberarLinha, relatar } of REGRAS) {
      if (deTeste && SO_FORA_DE_TESTE.has(tipo)) continue;
      if (liberarLinha && liberarLinha(conteudo)) continue;
      for (const m of conteudo.matchAll(re)) {
        if (aceitar && aceitar(m)) continue;
        achados.push({ arquivo, linha: i + 1, tipo: relatar ?? tipo, trecho: mascarar(m[0]) });
      }
    }
    for (const { re } of negra) {
      for (const m of conteudo.matchAll(re)) achados.push({ arquivo, linha: i + 1, tipo: "perfil", trecho: mascarar(m[0]) });
    }
    // N2: a impressão SHA256 de cada blob de chave é comparada com as host keys dos perfis (vale mesmo com a marca)
    if (impressoes.size) {
      for (const m of conteudo.matchAll(BLOB_CHAVE)) {
        if (impressoes.has(impressaoDoBlob(m[0]))) achados.push({ arquivo, linha: i + 1, tipo: "perfil", trecho: mascarar(m[0]) });
      }
    }
  });
  return achados;
}

/** Achados de um arquivo; binário (tem byte 0) não dá para verificar e vira achado. */
export function verificarConteudo(buf, rel, negra = []) {
  if (buf.includes(0)) return [{ arquivo: rel, linha: 0, tipo: "binario", trecho: "" }];
  return verificarTexto(buf.toString("utf8"), rel, negra);
}

/** Achados de uma lista de caminhos relativos (com "/") sob a raiz. `ler(rel)` devolve o conteúdo (padrão: disco). */
export function verificarArquivos(raiz, relativos, { negra = [], ler = rel => readFileSync(join(raiz, rel)) } = {}) {
  return relativos.flatMap(rel => verificarConteudo(ler(rel), rel, negra));
}

function listarPasta(pasta, prefixo = "") {
  return readdirSync(pasta, { withFileTypes: true }).flatMap(e => {
    const rel = prefixo + e.name;
    if (e.isDirectory()) return listarPasta(join(pasta, e.name), rel + "/");
    return [rel];
  });
}

/** Achados de todos os arquivos de uma pasta (recursivo). */
export function verificarPasta(pasta, negra = []) {
  return verificarArquivos(pasta, listarPasta(pasta).sort(), { negra });
}

export const formatar = a => `${a.arquivo}:${a.linha}: ${a.tipo} ${a.trecho}`.trimEnd();

function main(argv) {
  const [pasta, opcao, origem] = argv;
  if (!pasta || (opcao !== undefined && (opcao !== "--origem" || !origem)) || argv.length > 3) {
    console.error("uso: node tools/publicar/trava.mjs <pasta> [--origem <repo>]");
    return 2;
  }
  const abs = resolve(pasta);
  if (!existsSync(abs) || !statSync(abs).isDirectory()) {
    console.error(`trava: a pasta não existe: ${abs}`);
    return 2;
  }
  let negra;
  try {
    negra = listaNegra(origem ? resolve(origem) : RAIZ_PADRAO);
  } catch (err) {
    console.error(err.message);
    return 2;
  }
  const achados = verificarPasta(abs, negra);
  for (const a of achados) console.log(formatar(a));
  console.log(achados.length ? `trava: ${achados.length} achado(s)` : "trava: nenhum achado");
  return achados.length ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}

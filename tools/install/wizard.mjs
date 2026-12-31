// Wizard first-run (T79, OMNISERVER P2): guia um aparelho novo por adb → perfil → preflight → apps → setup.
// Cada passo diz o que você faz e o que o script faz. planejarWizard só instala com `confirmado` (o seu OK)
// e só depois de o preflight dar GO (código 0) ou GO com avisos (código 1).
// T153: instalar em um passo (adb → perfil → preflight → plano → "Instalar agora? (s/N)" → deploy → como desfazer).
//
//   node tools/install/wizard.mjs --perfil <id>                    -> plano na tela (lê o adb; roda o preflight; não instala)
//   node tools/install/wizard.mjs --novo-perfil <id> --usuario <usuario> --hostkey <SHA256:...> [--serial S]
//        -> cria profiles/<id>.json lendo o aparelho (só getprop e cmd wifi status); usuário e host key vêm do Termux
//           (whoami e ssh-keygen -lf $PREFIX/etc/ssh/ssh_host_ed25519_key.pub): o perfil nasce com a identidade presa
//   node tools/install/wizard.mjs --instalar <id> [--sim]          -> fluxo completo; com --sim o deploy roda em -DryRun
// Código de saída: 0 sem passo bloqueado / instalado / cancelado (N) · 1 bloqueado ou falhou · 2 uso errado
//                  · 3 sem resposta (entrada fechada antes do s/N: nada instalado).
import { execFile, spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { ipLocalValido, lerIpDoAdb } from "../lib/achar-aparelho.mjs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Apps que você instala no aparelho novo (ordem de instalação).
export const APPS = [
  { nome: "Termux", fonte: "F-Droid ou GitHub (não a Play Store: a versão da loja está velha)" },
  { nome: "Termux:Boot", fonte: "F-Droid ou GitHub, da mesma fonte do Termux" },
];

const ADB_PRONTO = "device";                 // só este estado do adb conta como aparelho pronto
const PERFIL_VALIDO = /^[a-z0-9_]{1,32}$/;   // regra do schema e do preflight (sem -), até 32: evita caminho com ../
const perfilValido = (perfilId) => typeof perfilId === "string" && PERFIL_VALIDO.test(perfilId);
const CODIGO_GO = 0, CODIGO_GO_AVISOS = 1, CODIGO_NO_GO = 2; // preflight: 0 GO, 1 GO com avisos, 2 NO-GO

/** Lê a saída do `adb devices`: uma linha por aparelho, "serial<TAB>estado". Função pura. */
export function lerDispositivosAdb(saida) {
  const dispositivos = [];
  for (const l of String(saida || "").split(/\r?\n/)) {
    const m = l.match(/^(\S+)\t(.+)$/);
    if (m) dispositivos.push({ serial: m[1], estado: m[2] });
  }
  return dispositivos;
}

const passo = (id, estado, voce, script, motivo = null) => ({ id, estado, voce, script, motivo });

/** Passo do adb a partir da leitura { ok, dispositivos, erro }. Falha do adb não vira "sem aparelho". */
function passoAdb(leitura) {
  const cabo = "lista os aparelhos com adb devices; não mexe no aparelho";
  if (!leitura.ok) {
    return passo("adb", "bloqueado", "Confira se o adb está instalado e no PATH deste PC.", cabo, `adb não rodou: ${leitura.erro}`);
  }
  if (leitura.dispositivos.length === 0) {
    return passo("adb", "bloqueado", "Ligue o celular ao PC pelo cabo USB e ative a depuração USB nas opções do desenvolvedor.",
      cabo, "nenhum aparelho no adb devices");
  }
  if (leitura.dispositivos.some(d => d.estado === ADB_PRONTO)) {
    return passo("adb", "pronto", "Nada: o aparelho já aparece autorizado.", "confirma o aparelho pelo adb devices");
  }
  const d = leitura.dispositivos[0];
  const motivo = d.estado === "unauthorized"
    ? "aparelho não autorizado: aceite a chave de depuração na tela"
    : `aparelho em estado ${d.estado}: não está pronto para uso`;
  return passo("adb", "bloqueado", "Na tela do celular, aceite a chave de depuração USB deste PC, ou reconecte o cabo.", cabo, motivo);
}

const USUARIO_VALIDO = /^u0_a\d{1,6}$/;                       // whoami do Termux
const HOSTKEY_VALIDA = /^SHA256:[A-Za-z0-9+/]{43}=?$/;         // ssh-keygen -lf da chave ed25519 de host
const COMANDO_NOVO = id => `node tools/install/wizard.mjs --novo-perfil ${id} --usuario <usuario> --hostkey <SHA256:...>`;
const COMO_TIRAR = "No Termux: whoami (usuário) e ssh-keygen -lf $PREFIX/etc/ssh/ssh_host_ed25519_key.pub (host key).";

/** Placeholders e identidade faltando num perfil (lista vazia = completo). network.ip null é aceito: o achador acha o IP. Função pura. */
export function faltasDoPerfil(perfil) {
  const net = perfil?.network ?? {};
  const faltas = [];
  if (!USUARIO_VALIDO.test(String(net.ssh_user ?? ""))) faltas.push(`network.ssh_user ausente ou provisório (${net.ssh_user ?? "vazio"})`);
  if (!HOSTKEY_VALIDA.test(String(net.ssh_hostkey_sha256 ?? ""))) faltas.push("network.ssh_hostkey_sha256 ausente ou provisória");
  if (net.ip != null && !ipLocalValido(net.ip)) faltas.push(`network.ip fictício ou fora da rede local (${net.ip}); use null para o achador procurar`);
  for (const campo of ["name", "brand", "model"]) {
    if (/<[^<>]+>/.test(String(perfil?.[campo] ?? ""))) faltas.push(`${campo} ainda é placeholder`);
  }
  return faltas;
}

/** Aceita "SHA256:..." ou a linha inteira do ssh-keygen -lf; devolve o SHA256:... ou lança erro claro. */
export function extrairHostkey(texto) {
  const t = String(texto ?? "").trim();
  if (/\((RSA|ECDSA|DSA)\)\s*$/i.test(t)) throw new Error("--hostkey: use a chave ed25519 ($PREFIX/etc/ssh/ssh_host_ed25519_key.pub), não RSA/ECDSA");
  const achados = t.split(/\s+/).filter(p => p.startsWith("SHA256:"));
  if (achados.length !== 1 || !HOSTKEY_VALIDA.test(achados[0])) {
    throw new Error("--hostkey inválida: cole a linha do ssh-keygen -lf $PREFIX/etc/ssh/ssh_host_ed25519_key.pub (SHA256: + 43 caracteres)");
  }
  return achados[0];
}

/** Passo do perfil: id inválido, arquivo ausente ou perfil com placeholder bloqueia. */
function passoPerfil(perfilId, existe, faltas = []) {
  if (!perfilValido(perfilId)) {
    return passo("perfil", "bloqueado", "Use um id simples, só com letras minúsculas, números e _ (por exemplo a15).",
      "recusa o id antes de abrir qualquer arquivo", "id de perfil inválido");
  }
  if (!existe) {
    return passo("perfil", "bloqueado", `Crie o perfil com: ${COMANDO_NOVO(perfilId)}. ${COMO_TIRAR}`,
      `confere profiles/${perfilId}.json; não cria o arquivo`, `perfil profiles/${perfilId}.json não existe`);
  }
  if (faltas.length) {
    return passo("perfil", "bloqueado", `Preencha em profiles/${perfilId}.json: ${faltas.join("; ")}. ${COMO_TIRAR}`,
      `confere profiles/${perfilId}.json; não instala com placeholder`, faltas.join("; "));
  }
  return passo("perfil", "pronto", "Nada: o perfil do aparelho já existe.", `confere profiles/${perfilId}.json; não cria nada`);
}

/** Monta o plano do wizard. adb, existePerfil e preflight entram como funções: os testes passam mocks. */
export async function planejarWizard({ perfilId, adb, existePerfil, preflight, lerPerfil = null, instalar = null, confirmado = false }) {
  const passoAdbPronto = passoAdb(await adb());
  const existe = perfilValido(perfilId) && existePerfil(perfilId);
  const passoPerfilPronto = passoPerfil(perfilId, existe, existe && lerPerfil ? faltasDeArquivo(lerPerfil, perfilId) : []);
  const passos = [passoAdbPronto, passoPerfilPronto];

  let codigo = null;
  if (passoAdbPronto.estado === "pronto" && passoPerfilPronto.estado === "pronto") {
    codigo = (await preflight({ perfilId })).codigo;
  }
  const liberado = codigo === CODIGO_GO || codigo === CODIGO_GO_AVISOS;
  if (codigo === null) {
    passos.push(passo("preflight", "bloqueado", "Espere o adb e o perfil ficarem prontos.", "roda o preflight só depois disso", "preflight não rodou"));
  } else if (codigo === CODIGO_GO) {
    passos.push(passo("preflight", "pronto", "Nada: o aparelho passou na checagem.", "roda o preflight (leitura) e mostra GO/NO-GO"));
  } else if (codigo === CODIGO_GO_AVISOS) {
    passos.push(passo("preflight", "aviso", `Leia os avisos no relatório (node tools/install/preflight.mjs --perfil ${perfilId}); dá para seguir.`,
      "roda o preflight (leitura) e mostra GO com avisos", "GO com avisos"));
  } else {
    passos.push(passo("preflight", "bloqueado", `Veja o item NO-GO no relatório (node tools/install/preflight.mjs --perfil ${perfilId}) e corrija antes de seguir.`,
      "roda o preflight (leitura) e mostra GO/NO-GO", `preflight deu código ${codigo}`));
  }

  passos.push(liberado
    ? passo("apps", "pronto", `Instale no aparelho: ${APPS.map(a => `${a.nome} (${a.fonte})`).join("; ")}.`,
      "mostra as instruções; instala só com o seu OK")
    : passo("apps", "bloqueado", "Instale os apps só depois do preflight dar GO.", "mostra as instruções; não instala nada", "preflight não está GO"));

  passos.push(liberado
    ? passo("setup", "pronto", `Responda s na pergunta "Instalar agora?" (com --instalar ${perfilId}); sem s, nada muda.`,
      `não executa nada sem o seu s; com ele chama tools/server/deploy.ps1 -Device ${perfilId}, que roda o setup.sh no Termux`)
    : passo("setup", "bloqueado", "Espere o preflight dar GO.", "mostra o comando de setup só depois do preflight", "preflight não está GO"));

  const instalados = [];
  if (confirmado && instalar && liberado) {
    for (const app of APPS) {
      await instalar(app);
      instalados.push(app.nome);
    }
  }
  return { perfilId, passos, instalados };
}

/** Texto do plano: uma linha por passo com o estado, e as linhas "Você:" e "script:" embaixo. */
export function formatarPlanoTexto(plano) {
  const linhas = [`Wizard do perfil ${plano.perfilId}`];
  for (const p of plano.passos) {
    linhas.push(`[${p.estado.toUpperCase()}] ${p.id}${p.motivo ? ` · ${p.motivo}` : ""}`);
    linhas.push(`      Você: ${p.voce}`);
    linhas.push(`      script: ${p.script}`);
  }
  return linhas.join("\n");
}

/** Faltas do perfil lido; JSON quebrado vira falta com o motivo (não passa calado). */
function faltasDeArquivo(lerPerfil, perfilId) {
  try { return faltasDoPerfil(lerPerfil(perfilId)); }
  catch (e) { return [`profiles/${perfilId}.json ilegível: ${e.message}`]; }
}

// ----- T153: perfil novo (só leitura do aparelho) -----
const PROPS_APARELHO = ["ro.product.model", "ro.product.manufacturer", "ro.serialno", "ro.product.cpu.abi"];
const PROPS_OBRIGATORIAS = ["ro.product.model", "ro.product.manufacturer", "ro.product.cpu.abi"];

/** IP do Wi-Fi pelo adb (cmd wifi status, só leitura; mesma leitura do achar-aparelho). Sem IP: null, nunca um IP fictício. */
async function ipDoWifi(adb, alvo) {
  try { return lerIpDoAdb(await adb(["-s", alvo, "shell", "cmd", "wifi", "status"])); }
  catch { return null; } // sem Wi-Fi pelo adb não impede o perfil: o achador procura pela host key depois
}

/** Escolhe o serial do adb: um só aparelho, ou o --serial pedido. Erro claro em vez de chutar. */
function escolherSerial(dispositivos, serial) {
  if (serial) {
    const d = dispositivos.find(x => x.serial === serial);
    if (!d) throw new Error(`o aparelho ${serial} não aparece no adb devices`);
    if (d.estado !== ADB_PRONTO) throw new Error(`o aparelho ${serial} está em estado ${d.estado}: aceite a depuração USB na tela`);
    return serial;
  }
  if (dispositivos.length === 0) throw new Error("nenhum aparelho no adb devices: ligue o cabo USB e ative a depuração USB");
  if (dispositivos.length > 1) throw new Error(`há ${dispositivos.length} aparelhos no adb: escolha um com --serial <serial> (${dispositivos.map(d => d.serial).join(", ")})`);
  const [d] = dispositivos;
  if (d.estado !== ADB_PRONTO) throw new Error(`o aparelho ${d.serial} está em estado ${d.estado}: aceite a depuração USB na tela`);
  return d.serial;
}

/**
 * Cria profiles/<id>.json a partir do modelo (profiles/exemplos/generico.json), lendo o aparelho só com getprop.
 * adb(args) devolve a saída do comando (os testes passam um falso). O ssh_user e a host key vêm do --usuario/--hostkey (identidade presa);
 * o IP vem do adb (ou null: o achador acha). Nunca sobrescreve (abre com "wx").
 */
export async function criarPerfilNovo({ id, usuario, hostkey, serial = null, adb, pastaPerfis, modelo }) {
  if (!perfilValido(id)) throw new Error(`id inválido: use de 1 a 32 caracteres a-z, 0-9 e _ (recebi ${JSON.stringify(id ?? "")})`);
  if (!USUARIO_VALIDO.test(String(usuario ?? ""))) throw new Error(`--usuario inválido: use o resultado do whoami no Termux (u0_a seguido de números; recebi ${JSON.stringify(usuario ?? "")})`);
  const chave = extrairHostkey(hostkey);
  const caminho = join(pastaPerfis, `${id}.json`);
  if (existsSync(caminho)) throw new Error(`o perfil profiles/${id}.json já existe: não sobrescrevo (use outro id ou --instalar ${id})`);
  const base = JSON.parse(readFileSync(modelo, "utf8"));

  const alvo = escolherSerial(lerDispositivosAdb(await adb(["devices"])), serial);
  const props = {};
  for (const prop of PROPS_APARELHO) props[prop] = String(await adb(["-s", alvo, "shell", "getprop", prop])).trim();
  for (const prop of PROPS_OBRIGATORIAS) {
    if (!props[prop]) throw new Error(`o aparelho ${alvo} não respondeu ${prop}: confira o cabo e a depuração USB`);
  }

  const fabricante = props["ro.product.manufacturer"], modeloAparelho = props["ro.product.model"];
  const perfil = {
    ...base,
    id,
    name: `${fabricante} ${modeloAparelho}`,
    brand: fabricante,
    model: modeloAparelho,
    serial: alvo, // o serial do adb (adb -s), não o ro.serialno: o achador usa este valor
    status: "novo",
    hardware: { architecture: props["ro.product.cpu.abi"] },
    network: { ...base.network, ip: await ipDoWifi(adb, alvo), ssh_user: usuario, ssh_hostkey_sha256: chave },
    notes: "Criado pelo wizard (--novo-perfil). network.ip é só uma dica (null = o achador procura); a host key prova a identidade.",
  };
  writeFileSync(caminho, JSON.stringify(perfil, null, 2) + "\n", { flag: "wx" });
  return { caminho, perfil };
}

// ----- T153: instalar em um passo -----
/** Como desfazer a instalação (o mesmo que docs/INSTALAR.md, seção Desfazer). */
export function textoDesfazer(perfilId) {
  return [
    `Como desfazer (perfil ${perfilId}):`,
    "  - Serviços: no Termux, sv down em cada serviço de $PREFIX/var/service e apague ~/.termux/boot/boot.sh.",
    "  - Arquivos: o servidor fica em ~/servidor/; apagar essa pasta remove o projeto e não toca nos seus arquivos.",
    "  - Pacotes: remova com pkg uninstall só os que nada mais usa (openssh, nodejs, git e outros).",
    "  - Celular: desligar a depuração USB desfaz o acesso pelo cabo.",
  ].join("\n");
}

/**
 * Fluxo de um comando: adb → perfil → preflight → plano → pergunta → deploy (só com "s") → como desfazer.
 * Tudo entra por injeção (os testes passam falsos). simular: o deploy recebe simular=true (deploy.ps1 -DryRun).
 * Devolve { estado: "bloqueado" | "cancelado" | "simulado" | "instalado" | "falhou", codigo }.
 */
export async function instalarUmPasso({ perfilId, adb, existePerfil, preflight, lerPerfil = null, perguntar, deploy, simular = false, escrever = console.log }) {
  const plano = await planejarWizard({ perfilId, adb, existePerfil, preflight, lerPerfil });
  escrever(formatarPlanoTexto(plano));
  if (plano.passos.some(p => p.estado === "bloqueado")) {
    escrever("Há passo bloqueado: corrija o que está acima e rode de novo. Nada foi instalado.");
    return { estado: "bloqueado", codigo: 1 };
  }
  const resposta = await perguntar(simular ? "Instalar agora? (s/N) [simulação: nada muda] " : "Instalar agora? (s/N) ");
  if (resposta === null) {
    escrever("Sem resposta (a entrada fechou): conta como N. Nada foi instalado.");
    return { estado: "sem_resposta", codigo: 3 };
  }
  if (String(resposta).trim().toLowerCase() !== "s") {
    escrever("Nada foi instalado.");
    return { estado: "cancelado", codigo: 0 };
  }
  if (simular) escrever(`[simulação] deploy.ps1 -Device ${perfilId} -DryRun: mostra os comandos sem executar.`);
  const { codigo } = await deploy({ perfilId, simular });
  const ok = codigo === 0;
  if (!ok) escrever(`O deploy falhou (código ${codigo}). Veja a mensagem acima; o que já foi feito pode ser desfeito assim:`);
  else escrever(simular ? "Simulação concluída: nada mudou no aparelho." : "Instalação concluída.");
  escrever(textoDesfazer(perfilId));
  if (!ok) return { estado: "falhou", codigo: 1 };
  return { estado: simular ? "simulado" : "instalado", codigo: 0 };
}

// ----- CLI: adb, preflight e deploy reais (preflight pela própria CLI, com a trava e o achador); deploy só com o seu s -----
const PREFLIGHT_CLI = join(dirname(fileURLToPath(import.meta.url)), "preflight.mjs");

/** Código do preflight a partir da saída --json. Só vale o `codigo` 0, 1 ou 2 de um JSON legível; o resto é NO-GO. Função pura. */
export function lerCodigoPreflight(saida) {
  try {
    const codigo = JSON.parse(String(saida || "")).codigo;
    return codigo === CODIGO_GO || codigo === CODIGO_GO_AVISOS || codigo === CODIGO_NO_GO ? codigo : CODIGO_NO_GO;
  } catch {
    return CODIGO_NO_GO;
  }
}

/** Roda o preflight.mjs como processo próprio (a trava e o achador ficam lá). Saída ilegível ou erro = NO-GO. */
export function preflightPelaCli(perfilId, caminho = PREFLIGHT_CLI) {
  return new Promise(resolver => {
    // O código de saída não decide: o preflight sai com 1 no GO com avisos. Vale o JSON.
    execFile(process.execPath, [caminho, "--perfil", perfilId, "--json"], { timeout: 180000 }, (_erro, saida) => {
      resolver({ codigo: lerCodigoPreflight(saida) });
    });
  });
}

const ADB = process.env.ADB || "adb";          // mesmo $env:ADB do tools/common.ps1
const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const DEPLOY_PS1 = join(RAIZ, "tools", "server", "deploy.ps1");

/** adb reais: { ok, dispositivos, erro }. Erro do adb (fora do PATH, travado) não vira "sem aparelho". */
function adbReal() {
  return new Promise(resolver => {
    execFile(ADB, ["devices"], { timeout: 10000 }, (erro, saida) => {
      if (erro) return resolver({ ok: false, dispositivos: [], erro: erro.message });
      resolver({ ok: true, dispositivos: lerDispositivosAdb(saida), erro: null });
    });
  });
}

/** adb real para o perfil novo: devolve a saída; erro do adb vira erro claro (sem argumento de shell: execFile). */
function adbSaida(args) {
  return new Promise((resolver, rejeitar) => {
    execFile(ADB, args, { timeout: 10000 }, (erro, saida) => {
      if (erro) return rejeitar(new Error(`adb ${args.join(" ")} falhou: ${erro.message}`));
      resolver(saida);
    });
  });
}

/** Deploy real: deploy.ps1 -Device <id> (e -DryRun na simulação), com a saída na tela. */
function deployReal({ perfilId, simular }) {
  const argv = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", DEPLOY_PS1, "-Device", perfilId, ...(simular ? ["-DryRun"] : [])];
  return new Promise(resolver => {
    const p = spawn("powershell", argv, { stdio: "inherit" });
    p.on("error", e => { console.error(`[wizard] não consegui chamar o PowerShell: ${e.message}`); resolver({ codigo: 1 }); });
    p.on("close", codigo => resolver({ codigo: codigo ?? 1 }));
  });
}

/** Pergunta no terminal. Se a entrada fechar (EOF, stdin fechado) antes da resposta, devolve null (conta como N). */
export function perguntarNoTerminal(texto, { entrada = process.stdin, saida = process.stdout } = {}) {
  return new Promise(resolver => {
    const rl = createInterface({ input: entrada, output: saida ?? undefined, terminal: false });
    let respondeu = false;
    rl.once("close", () => { if (!respondeu) resolver(null); });
    if (saida) saida.write(texto);
    rl.once("line", linha => { respondeu = true; resolver(linha); rl.close(); });
  });
}

const USO = "uso: node tools/install/wizard.mjs --perfil <id> | --novo-perfil <id> --usuario <usuario> --hostkey <SHA256:...> [--serial <serial>] | --instalar <id> [--sim]";

/** Dependências reais da CLI para uma pasta de perfis (adb, existe, lê e preflight). Exportada para o teste da ligação. */
export function depsDaPasta(pastaPerfis) {
  return {
    adb: adbReal,
    existePerfil: id => existsSync(join(pastaPerfis, `${id}.json`)),
    lerPerfil: id => JSON.parse(readFileSync(join(pastaPerfis, `${id}.json`), "utf8")),
    preflight: ({ perfilId: id }) => preflightPelaCli(id),
  };
}

const ehCli = !!process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (ehCli) {
  const args = process.argv.slice(2);
  const valorDe = flag => (args.includes(flag) ? args[args.indexOf(flag) + 1] ?? "" : null);
  const perfilId = valorDe("--perfil"), novoId = valorDe("--novo-perfil"), instalarId = valorDe("--instalar");
  const pastaPerfis = join(RAIZ, "profiles");
  const deps = depsDaPasta(pastaPerfis);
  (async () => {
    if (novoId !== null) {
      try {
        const { perfil } = await criarPerfilNovo({ id: novoId, usuario: valorDe("--usuario"), hostkey: valorDe("--hostkey"),
          serial: valorDe("--serial"), adb: adbSaida, pastaPerfis,
          modelo: join(pastaPerfis, "exemplos", "generico.json") });
        console.log(`Perfil criado: profiles/${perfil.id}.json (${perfil.name}, serial ${perfil.serial}, status novo).`);
        console.log(`Usuário ${perfil.network.ssh_user}, host key presa; IP ${perfil.network.ip ?? "a procurar (o achador confere a host key)"}.`);
        console.log(`Próximo passo: node tools/install/wizard.mjs --instalar ${perfil.id}`);
        return 0;
      } catch (e) { console.error(`[wizard] ${e.message}`); return 1; }
    }
    if (instalarId !== null) {
      const r = await instalarUmPasso({ ...deps, perfilId: instalarId, simular: args.includes("--sim"), perguntar: perguntarNoTerminal, deploy: deployReal });
      return r.codigo;
    }
    if (!perfilId) { console.error(`[wizard] ${USO}`); return 2; }
    const plano = await planejarWizard({ ...deps, perfilId });
    console.log(formatarPlanoTexto(plano));
    return plano.passos.some(p => p.estado === "bloqueado") ? 1 : 0;
  })()
    .then(code => { process.exitCode = code; })
    .catch(e => { console.error(`[wizard] falhou: ${e.message}`); process.exitCode = 2; });
}

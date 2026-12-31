// T153: instalar em um passo. adb, preflight, pergunta e deploy entram como mock: nenhum teste toca aparelho nem instala nada.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { Readable } from "node:stream";
import { criarPerfilNovo, instalarUmPasso, textoDesfazer, perguntarNoTerminal, faltasDoPerfil, extrairHostkey, planejarWizard, depsDaPasta } from "../wizard.mjs";
import { achar, impressaoDeChave } from "../../lib/achar-aparelho.mjs";

const MODELO = fileURLToPath(new URL("../../../profiles/exemplos/generico.json", import.meta.url));
const SCHEMA = JSON.parse(readFileSync(fileURLToPath(new URL("../../../profiles/schema.json", import.meta.url)), "utf8"));

const PROPS = {
  "ro.product.model": "Modelo Falso X1",
  "ro.product.manufacturer": "Fabricante",
  "ro.serialno": "SERIAL-FALSO-01",
  "ro.product.cpu.abi": "arm64-v8a",
};

// identidade do aparelho falso: chave de host ed25519 inventada (a impressão tem 43 caracteres, como a do ssh-keygen)
const HOSTKEY = `SHA256:${impressaoDeChave(Buffer.from("chave-de-host-falsa-t153").toString("base64"))}`;
const USUARIO = "u0_a123";
const IDENT = { usuario: USUARIO, hostkey: HOSTKEY };
const IP_WIFI = "192.168.77.40";
const WIFI_STATUS = `Wifi is enabled\nWifiInfo: SSID: "casa", BSSID: 00:00:00:00:00:00, IP: /${IP_WIFI}, Security type: 2\n`;

/** adb falso: `devices` devolve a lista dada; getprop devolve PROPS; `cmd wifi status` devolve o Wi-Fi. Guarda cada chamada. */
function adbFalso(linhas = ["SERIAL-FALSO-01\tdevice"], props = PROPS, wifi = WIFI_STATUS) {
  const chamadas = [];
  const adb = async (args) => {
    chamadas.push(args);
    if (args[0] === "devices") return `List of devices attached\n${linhas.join("\n")}\n\n`;
    if (args[0] === "-s" && args[2] === "shell" && args[3] === "getprop") return `${props[args[4]] ?? ""}\r\n`;
    if (args[0] === "-s" && args.slice(2).join(" ") === "shell cmd wifi status") {
      if (wifi instanceof Error) throw wifi;
      return wifi;
    }
    throw new Error(`adb falso: chamada inesperada ${args.join(" ")}`);
  };
  return { adb, chamadas };
}

const pastaVazia = () => mkdtempSync(join(tmpdir(), "t153-perfis-"));

// ----- --novo-perfil -----
test("novo perfil: lê o aparelho só com getprop e wifi status e cria profiles/<id>.json completo, sem placeholder", async () => {
  const pasta = pastaVazia();
  const { adb, chamadas } = adbFalso();

  const r = await criarPerfilNovo({ ...IDENT, id: "meu_cel", adb, pastaPerfis: pasta, modelo: MODELO });

  const perfil = JSON.parse(readFileSync(join(pasta, "meu_cel.json"), "utf8"));
  assert.equal(r.caminho, join(pasta, "meu_cel.json"));
  assert.equal(perfil.id, "meu_cel");
  assert.equal(perfil.model, "Modelo Falso X1");
  assert.equal(perfil.brand, "Fabricante");
  assert.equal(perfil.serial, "SERIAL-FALSO-01");
  assert.equal(perfil.hardware.architecture, "arm64-v8a");
  assert.equal(perfil.status, "novo");
  assert.equal(perfil.network.ip, IP_WIFI);
  assert.equal(perfil.network.ssh_user, USUARIO);
  assert.equal(perfil.network.ssh_hostkey_sha256, HOSTKEY);
  assert.equal(perfil.network.ssh_port, 8022);
  assert.deepEqual(faltasDoPerfil(perfil), []);
  assert.doesNotMatch(JSON.stringify(perfil), /u0_aXXX|<[a-z_]+>|192\.0\.2\./);
  // só leitura: devices + os quatro getprop + cmd wifi status, nada mais
  const comandos = chamadas.filter(a => a[0] !== "devices");
  assert.equal(comandos.length, 5);
  for (const a of comandos) assert.deepEqual(a.slice(0, 3), ["-s", "SERIAL-FALSO-01", "shell"]);
  assert.deepEqual(comandos.filter(a => a[3] === "getprop").map(a => a[4]).sort(), Object.keys(PROPS).sort());
  assert.equal(comandos.filter(a => a.slice(3).join(" ") === "cmd wifi status").length, 1);
});

test("novo perfil: o id e o status batem com o schema dos perfis", async () => {
  const pasta = pastaVazia();
  await criarPerfilNovo({ ...IDENT, id: "meu_cel", adb: adbFalso().adb, pastaPerfis: pasta, modelo: MODELO });
  const perfil = JSON.parse(readFileSync(join(pasta, "meu_cel.json"), "utf8"));
  assert.match(perfil.id, new RegExp(SCHEMA.properties.id.pattern));
  const st = SCHEMA.properties.status;
  assert.equal(st.type, "string");
  if (st.enum) assert.ok(st.enum.includes("novo"));
  for (const campo of SCHEMA.required) assert.ok(perfil[campo], `falta ${campo}`);
});

test("novo perfil: id inválido é recusado antes de tocar no adb ou em arquivo", async () => {
  for (const id of ["", "A15", "../x", "meu cel", "a".repeat(33), "com-hifen", undefined]) {
    const pasta = pastaVazia();
    const { adb, chamadas } = adbFalso();
    await assert.rejects(criarPerfilNovo({ ...IDENT, id, adb, pastaPerfis: pasta, modelo: MODELO }), /id inválido/);
    assert.equal(chamadas.length, 0, `id ${id}`);
  }
  // o limite é 32: exatamente 32 passa
  await criarPerfilNovo({ ...IDENT, id: "a".repeat(32), adb: adbFalso().adb, pastaPerfis: pastaVazia(), modelo: MODELO });
});

test("novo perfil: perfil que já existe nunca é sobrescrito e o adb nem é chamado", async () => {
  const pasta = pastaVazia();
  writeFileSync(join(pasta, "meu_cel.json"), "ORIGINAL");
  const { adb, chamadas } = adbFalso();
  await assert.rejects(criarPerfilNovo({ ...IDENT, id: "meu_cel", adb, pastaPerfis: pasta, modelo: MODELO }), /já existe/);
  assert.equal(readFileSync(join(pasta, "meu_cel.json"), "utf8"), "ORIGINAL");
  assert.equal(chamadas.length, 0);
});

test("novo perfil: se o arquivo aparecer durante a leitura do aparelho, também não sobrescreve", async () => {
  const pasta = pastaVazia();
  const { adb: base } = adbFalso();
  const adb = async (args) => {
    if (args[4] === "ro.product.cpu.abi") writeFileSync(join(pasta, "meu_cel.json"), "OUTRO PROCESSO");
    return base(args);
  };
  await assert.rejects(criarPerfilNovo({ ...IDENT, id: "meu_cel", adb, pastaPerfis: pasta, modelo: MODELO }), /EEXIST/);
  assert.equal(readFileSync(join(pasta, "meu_cel.json"), "utf8"), "OUTRO PROCESSO");
});

test("novo perfil: mais de um aparelho no adb sem --serial é recusado; com --serial lê o escolhido", async () => {
  const linhas = ["SERIAL-A\tdevice", "SERIAL-B\tdevice"];
  const pasta = pastaVazia();
  await assert.rejects(criarPerfilNovo({ ...IDENT, id: "meu_cel", adb: adbFalso(linhas).adb, pastaPerfis: pasta, modelo: MODELO }), /--serial/);
  assert.equal(existsSync(join(pasta, "meu_cel.json")), false);

  const { adb, chamadas } = adbFalso(linhas);
  await criarPerfilNovo({ ...IDENT, id: "meu_cel", serial: "SERIAL-B", adb, pastaPerfis: pasta, modelo: MODELO });
  assert.ok(chamadas.filter(a => a[0] === "-s").every(a => a[1] === "SERIAL-B"));
});

test("novo perfil: --serial que não está no adb, nenhum aparelho ou aparelho não autorizado são recusados sem criar arquivo", async () => {
  const casos = [
    { linhas: ["SERIAL-A\tdevice"], serial: "SERIAL-Z", erro: /SERIAL-Z/ },
    { linhas: [], serial: null, erro: /nenhum aparelho/ },
    { linhas: ["SERIAL-A\tunauthorized"], serial: null, erro: /unauthorized/ },
  ];
  for (const c of casos) {
    const pasta = pastaVazia();
    await assert.rejects(criarPerfilNovo({ ...IDENT, id: "meu_cel", serial: c.serial, adb: adbFalso(c.linhas).adb, pastaPerfis: pasta, modelo: MODELO }), c.erro);
    assert.equal(existsSync(join(pasta, "meu_cel.json")), false);
  }
});

test("novo perfil: getprop vazio de modelo ou fabricante é erro claro; serial vazio usa o serial do adb", async () => {
  const pasta = pastaVazia();
  await assert.rejects(criarPerfilNovo({ ...IDENT, id: "meu_cel", adb: adbFalso(undefined, { ...PROPS, "ro.product.model": "" }).adb, pastaPerfis: pasta, modelo: MODELO }), /ro\.product\.model/);
  await assert.rejects(criarPerfilNovo({ ...IDENT, id: "meu_cel", adb: adbFalso(undefined, { ...PROPS, "ro.product.manufacturer": "" }).adb, pastaPerfis: pasta, modelo: MODELO }), /ro\.product\.manufacturer/);
  assert.equal(existsSync(join(pasta, "meu_cel.json")), false);
  await criarPerfilNovo({ ...IDENT, id: "meu_cel", adb: adbFalso(undefined, { ...PROPS, "ro.serialno": "" }).adb, pastaPerfis: pasta, modelo: MODELO });
  assert.equal(JSON.parse(readFileSync(join(pasta, "meu_cel.json"), "utf8")).serial, "SERIAL-FALSO-01");
});

test("novo perfil: pasta de perfis que não existe é erro, não cria pasta", async () => {
  const pasta = join(pastaVazia(), "nao-existe");
  await assert.rejects(criarPerfilNovo({ ...IDENT, id: "meu_cel", adb: adbFalso().adb, pastaPerfis: pasta, modelo: MODELO }));
  assert.equal(existsSync(pasta), false);
});

// ----- --instalar -----
const adbPronto = async () => ({ ok: true, dispositivos: [{ serial: "SERIAL-FALSO-01", estado: "device" }], erro: null });
const preflightGo = async () => ({ codigo: 0 });

function cenario({ resposta = "s", preflight = preflightGo, existePerfil = () => true, adb = adbPronto, simular = false, codigoDeploy = 0 } = {}) {
  const ordem = [];
  const saida = [];
  const deploys = [];
  const deps = {
    perfilId: "meu_cel",
    simular,
    adb: async () => { ordem.push("adb"); return adb(); },
    existePerfil: (id) => { ordem.push("perfil"); return existePerfil(id); },
    preflight: async (a) => { ordem.push("preflight"); return preflight(a); },
    perguntar: async (texto) => { ordem.push("pergunta"); saida.push(texto); return resposta; },
    deploy: async (a) => { ordem.push("deploy"); deploys.push(a); return { codigo: codigoDeploy }; },
    escrever: (l) => saida.push(l),
  };
  return { deps, ordem, saida, deploys };
}

test("instalar: ordem adb, perfil, preflight, plano, pergunta e deploy com o id; no fim mostra como desfazer", async () => {
  const c = cenario();
  const r = await instalarUmPasso(c.deps);
  assert.deepEqual(c.ordem, ["adb", "perfil", "preflight", "pergunta", "deploy"]);
  assert.deepEqual(c.deploys, [{ perfilId: "meu_cel", simular: false }]);
  assert.equal(r.estado, "instalado");
  assert.equal(r.codigo, 0);
  const texto = c.saida.join("\n");
  const iPlano = texto.indexOf("Wizard do perfil meu_cel");
  const iPergunta = texto.indexOf("Instalar agora? (s/N)");
  const iDesfazer = texto.indexOf(textoDesfazer("meu_cel"));
  assert.ok(iPlano >= 0 && iPergunta > iPlano && iDesfazer > iPergunta, "plano, pergunta e desfazer nessa ordem");
  assert.match(textoDesfazer("meu_cel"), /sv down/);
  assert.match(textoDesfazer("meu_cel"), /~\/servidor/);
});

test("instalar: sem s (Enter, n, sim) não chama o deploy e diz que nada mudou", async () => {
  for (const resposta of ["", "n", "N", "sim", "x"]) {
    const c = cenario({ resposta });
    const r = await instalarUmPasso(c.deps);
    assert.equal(c.deploys.length, 0, `resposta ${JSON.stringify(resposta)}`);
    assert.equal(r.estado, "cancelado");
    assert.match(c.saida.join("\n"), /Nada foi instalado/);
  }
  for (const resposta of ["S", " s "]) {
    const c = cenario({ resposta });
    await instalarUmPasso(c.deps);
    assert.equal(c.deploys.length, 1, `resposta ${JSON.stringify(resposta)}`);
  }
});

test("instalar: passo bloqueado (sem aparelho, sem perfil ou preflight NO-GO) não pergunta nem chama o deploy", async () => {
  const bloqueios = [
    { adb: async () => ({ ok: true, dispositivos: [], erro: null }) },
    { existePerfil: () => false },
    { preflight: async () => ({ codigo: 2 }) },
  ];
  for (const b of bloqueios) {
    const c = cenario(b);
    const r = await instalarUmPasso(c.deps);
    assert.equal(r.estado, "bloqueado");
    assert.equal(r.codigo, 1);
    assert.ok(!c.ordem.includes("pergunta") && !c.ordem.includes("deploy"));
  }
});

test("instalar: GO com avisos ainda pergunta e instala com s", async () => {
  const c = cenario({ preflight: async () => ({ codigo: 1 }) });
  const r = await instalarUmPasso(c.deps);
  assert.equal(r.estado, "instalado");
});

test("instalar --sim: faz tudo, mas o deploy vai como simulação e a saída avisa que nada mudou", async () => {
  const c = cenario({ simular: true });
  const r = await instalarUmPasso(c.deps);
  assert.deepEqual(c.deploys, [{ perfilId: "meu_cel", simular: true }]);
  assert.equal(r.estado, "simulado");
  assert.equal(r.codigo, 0);
  assert.match(c.saida.join("\n"), /simula/i);
});

test("instalar: deploy que falha devolve código 1, diz que falhou e ainda mostra como desfazer", async () => {
  const c = cenario({ codigoDeploy: 3 });
  const r = await instalarUmPasso(c.deps);
  assert.equal(r.estado, "falhou");
  assert.equal(r.codigo, 1);
  const texto = c.saida.join("\n");
  assert.match(texto, /falhou/);
  assert.ok(texto.includes(textoDesfazer("meu_cel")));
});

test("novo perfil: --usuario e --hostkey são obrigatórios e validados antes do adb", async () => {
  const ruins = [
    { usuario: undefined, erro: /--usuario/ }, { usuario: "u0_aXXX", erro: /--usuario/ }, { usuario: "root", erro: /--usuario/ },
    { usuario: "u0_a1234567", erro: /--usuario/ }, { usuario: "u0_a12 ", erro: /--usuario/ },
    { hostkey: undefined, erro: /--hostkey/ }, { hostkey: "SHA256:<preencher>", erro: /--hostkey/ },
    { hostkey: HOSTKEY.slice(0, -1), erro: /--hostkey/ }, { hostkey: `${HOSTKEY}x`, erro: /--hostkey/ },
    { hostkey: HOSTKEY.replace("SHA256:", "MD5:"), erro: /--hostkey/ },
  ];
  for (const r of ruins) {
    const pasta = pastaVazia();
    const { adb, chamadas } = adbFalso();
    await assert.rejects(criarPerfilNovo({ ...IDENT, ...r, id: "meu_cel", adb, pastaPerfis: pasta, modelo: MODELO }), r.erro, JSON.stringify(r));
    assert.equal(chamadas.length, 0, JSON.stringify(r));
    assert.equal(existsSync(join(pasta, "meu_cel.json")), false);
  }
  await criarPerfilNovo({ ...IDENT, usuario: "u0_a123456", hostkey: `${HOSTKEY}=`, id: "meu_cel", adb: adbFalso().adb, pastaPerfis: pastaVazia(), modelo: MODELO });
});

test("extrairHostkey: aceita a linha inteira do ssh-keygen -lf ou só o SHA256; recusa chave que não é ed25519", () => {
  assert.equal(extrairHostkey(HOSTKEY), HOSTKEY);
  assert.equal(extrairHostkey(`256 ${HOSTKEY} root@localhost (ED25519)`), HOSTKEY);
  assert.equal(extrairHostkey(`  256 ${HOSTKEY} no comment (ED25519)\r\n`), HOSTKEY);
  assert.throws(() => extrairHostkey(`3072 ${HOSTKEY} root@localhost (RSA)`), /ed25519/i);
  assert.throws(() => extrairHostkey("256 MD5:aa:bb root@localhost (ED25519)"), /--hostkey/);
  assert.throws(() => extrairHostkey(`${HOSTKEY} ${HOSTKEY}`), /--hostkey/);
  assert.throws(() => extrairHostkey(""), /--hostkey/);
});

test("novo perfil: Wi-Fi sem IP (ou adb que falha nessa leitura) grava ip null, nunca IP fictício", async () => {
  for (const wifi of ["Wifi is disabled\n", new Error("cmd: Can't find service: wifi")]) {
    const pasta = pastaVazia();
    await criarPerfilNovo({ ...IDENT, id: "meu_cel", adb: adbFalso(undefined, PROPS, wifi).adb, pastaPerfis: pasta, modelo: MODELO });
    const perfil = JSON.parse(readFileSync(join(pasta, "meu_cel.json"), "utf8"));
    assert.equal(perfil.network.ip, null);
    assert.deepEqual(faltasDoPerfil(perfil), []);
  }
});

test("ponta a ponta: o perfil criado passa no achar() com identidade provada (rede e adb falsos); chave diferente é recusada", async () => {
  const pasta = pastaVazia();
  await criarPerfilNovo({ ...IDENT, id: "meu_cel", adb: adbFalso().adb, pastaPerfis: pasta, modelo: MODELO });
  const perfil = JSON.parse(readFileSync(join(pasta, "meu_cel.json"), "utf8"));
  const rede = (impressao) => ({
    portaAberta: async (ip, porta) => ip === IP_WIFI && porta === 8022,
    impressao: async () => ({ impressao }),
    ipPeloAdb: async () => ({ ip: IP_WIFI }),
    interfaces: () => ({}),
  });
  const opcoes = (impressao) => ({ rede: rede(impressao), cacheDir: pastaVazia(), varrer: false });

  const ok = await achar(perfil, opcoes(HOSTKEY.replace("SHA256:", "")));
  assert.equal(ok.ok, true);
  assert.equal(ok.ip, IP_WIFI);
  assert.equal(ok.verificado, true);

  const estranho = await achar(perfil, opcoes(impressaoDeChave(Buffer.from("outra-chave").toString("base64"))));
  assert.equal(estranho.ok, false);

  // ip null no perfil: o achador acha pelo adb e prova a identidade do mesmo jeito
  const semIp = await achar({ ...perfil, network: { ...perfil.network, ip: null } }, opcoes(HOSTKEY));
  assert.equal(semIp.ok, true);
  assert.equal(semIp.via, "adb");
  assert.equal(semIp.verificado, true);
});

test("faltasDoPerfil: aponta usuário provisório, <preencher>, host key ausente e IP fictício", () => {
  const bom = { id: "x", name: "X", brand: "B", network: { ip: IP_WIFI, ssh_user: USUARIO, ssh_hostkey_sha256: HOSTKEY } };
  assert.deepEqual(faltasDoPerfil(bom), []);
  assert.deepEqual(faltasDoPerfil({ ...bom, network: { ...bom.network, ip: null } }), []);
  const casos = [
    [{ ssh_user: "u0_aXXX" }, /ssh_user/], [{ ssh_user: undefined }, /ssh_user/],
    [{ ssh_hostkey_sha256: "SHA256:<preencher>" }, /ssh_hostkey_sha256/], [{ ssh_hostkey_sha256: undefined }, /ssh_hostkey_sha256/],
    [{ ip: "192.0.2.10" }, /network\.ip/],
  ];
  for (const [mudanca, erro] of casos) {
    const faltas = faltasDoPerfil({ ...bom, network: { ...bom.network, ...mudanca } });
    assert.equal(faltas.length, 1, JSON.stringify(mudanca));
    assert.match(faltas[0], erro);
  }
  assert.match(faltasDoPerfil({ ...bom, brand: "<marca>" }).join(" "), /brand/);
  assert.ok(faltasDoPerfil({}).length >= 2, "perfil sem network");
});

test("instalar: perfil com placeholder é recusado com mensagem clara, antes do preflight e da pergunta", async () => {
  const lido = { id: "meu_cel", name: "X", brand: "B", network: { ip: "192.0.2.10", ssh_user: "u0_aXXX", ssh_hostkey_sha256: "SHA256:<preencher>" } };
  let preflights = 0, perguntas = 0, deploys = 0;
  const saida = [];
  const r = await instalarUmPasso({
    perfilId: "meu_cel",
    adb: async () => ({ ok: true, dispositivos: [{ serial: "S", estado: "device" }], erro: null }),
    existePerfil: () => true,
    lerPerfil: () => lido,
    preflight: async () => { preflights += 1; return { codigo: 0 }; },
    perguntar: async () => { perguntas += 1; return "s"; },
    deploy: async () => { deploys += 1; return { codigo: 0 }; },
    escrever: l => saida.push(l),
  });
  assert.equal(r.estado, "bloqueado");
  assert.equal(preflights + perguntas + deploys, 0);
  const texto = saida.join("\n");
  assert.match(texto, /\[BLOQUEADO\] perfil · .*ssh_user/);
  assert.ok(texto.includes("profiles/meu_cel.json"));
  assert.match(texto, /whoami/);
  assert.ok(texto.includes("ssh-keygen -lf $PREFIX/etc/ssh/ssh_host_ed25519_key.pub"));
});

test("plano: perfil que não existe manda criar com --novo-perfil <id>", async () => {
  const plano = await planejarWizard({ perfilId: "meu_cel", adb: async () => ({ ok: true, dispositivos: [{ serial: "S", estado: "device" }], erro: null }),
    existePerfil: () => false, preflight: async () => ({ codigo: 0 }) });
  assert.match(plano.passos.find(p => p.id === "perfil").voce, /node tools\/install\/wizard\.mjs --novo-perfil meu_cel --usuario <usuario> --hostkey <SHA256:/);
});

test("pergunta no terminal: entrada fechada (EOF) devolve null, e o fluxo trata como N com código próprio", async () => {
  const fechada = Readable.from([]);
  assert.equal(await perguntarNoTerminal("Instalar agora? (s/N) ", { entrada: fechada, saida: null }), null);
  assert.equal(await perguntarNoTerminal("x ", { entrada: Readable.from(["s\n"]), saida: null }), "s");

  const c = cenario({ resposta: null });
  const r = await instalarUmPasso(c.deps);
  assert.equal(c.deploys.length, 0);
  assert.equal(r.estado, "sem_resposta");
  assert.equal(r.codigo, 3);
  assert.match(c.saida.join("\n"), /Nada foi instalado/);
});

// ----- CLI de verdade, com ADB apontando para um caminho que não existe: nada chega a um aparelho -----
const WIZARD = fileURLToPath(new URL("../wizard.mjs", import.meta.url));
function rodarCli(args) {
  const env = { ...process.env, ADB: join(tmpdir(), "t153-adb-que-nao-existe.exe") };
  return new Promise(resolver => execFile(process.execPath, [WIZARD, ...args], { timeout: 20000, env },
    (erro, stdout, stderr) => resolver({ codigo: erro ? erro.code : 0, stdout, stderr })));
}

test("CLI --novo-perfil: id inválido e perfil já existente saem com 1 antes do adb", async () => {
  const invalido = await rodarCli(["--novo-perfil", "../x", "--usuario", USUARIO, "--hostkey", HOSTKEY]);
  assert.equal(invalido.codigo, 1);
  assert.match(invalido.stderr, /id inválido/);
  const existe = await rodarCli(["--novo-perfil", "_template", "--usuario", USUARIO, "--hostkey", HOSTKEY]);
  assert.equal(existe.codigo, 1);
  assert.match(existe.stderr, /já existe/);
});

test("CLI --instalar: adb que não roda bloqueia, não pergunta e sai com 1", async () => {
  const r = await rodarCli(["--instalar", "meu_cel_que_nao_existe", "--sim"]);
  assert.equal(r.codigo, 1);
  assert.match(r.stdout, /\[BLOQUEADO\] adb · adb não rodou/);
  assert.doesNotMatch(r.stdout, /Instalar agora/);
  assert.match(r.stdout, /Nada foi instalado/);
});

test("CLI sem modo sai com 2 e mostra o uso com os três modos", async () => {
  const r = await rodarCli([]);
  assert.equal(r.codigo, 2);
  for (const m of ["--perfil", "--novo-perfil", "--usuario", "--hostkey", "--instalar", "--sim"]) assert.ok(r.stderr.includes(m), m);
});

test("CLI usa a pasta de perfis para existir e ler: perfil com placeholder na pasta é recusado pelo fluxo real de leitura", async () => {
  const pasta = pastaVazia();
  writeFileSync(join(pasta, "meu_cel.json"), JSON.stringify({ id: "meu_cel", name: "X", brand: "B", network: { ssh_user: "u0_aXXX" } }));
  const deps = depsDaPasta(pasta);
  assert.equal(deps.existePerfil("meu_cel"), true);
  assert.equal(deps.existePerfil("outro"), false);
  assert.equal(deps.lerPerfil("meu_cel").network.ssh_user, "u0_aXXX");
  const plano = await planejarWizard({ ...deps, perfilId: "meu_cel", adb: async () => ({ ok: true, dispositivos: [{ serial: "S", estado: "device" }], erro: null }),
    preflight: async () => { throw new Error("preflight não devia rodar"); } });
  assert.equal(plano.passos.find(p => p.id === "perfil").estado, "bloqueado");
});

test("novo perfil: grava o serial que o adb aceita (adb -s), mesmo se ro.serialno for diferente", async () => {
  const pasta = pastaVazia();
  await criarPerfilNovo({ ...IDENT, id: "meu_cel", adb: adbFalso(undefined, { ...PROPS, "ro.serialno": "OUTRO-SERIAL-99" }).adb, pastaPerfis: pasta, modelo: MODELO });
  assert.equal(JSON.parse(readFileSync(join(pasta, "meu_cel.json"), "utf8")).serial, "SERIAL-FALSO-01");
});

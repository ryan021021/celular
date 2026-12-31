// T79: wizard first-run. adb e preflight entram como mock: nenhum teste toca aparelho nem instala nada.
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { planejarWizard, formatarPlanoTexto, lerDispositivosAdb, lerCodigoPreflight, preflightPelaCli } from "../wizard.mjs";

const WIZARD = fileURLToPath(new URL("../wizard.mjs", import.meta.url));

const SERIAL = "SERIAL-FALSO-01";
const adbDispositivos = (estado) => async () => ({ ok: true, dispositivos: estado ? [{ serial: SERIAL, estado }] : [], erro: null });
const adbComAparelho = adbDispositivos("device");
const adbSemAparelho = adbDispositivos(null);
const adbNaoAutorizado = adbDispositivos("unauthorized");
const adbOffline = adbDispositivos("offline");
const adbFalhou = async () => ({ ok: false, dispositivos: [], erro: "adb: comando não encontrado" });
const preflightGo = async () => ({ codigo: 0 });
const preflightAviso = async () => ({ codigo: 1 });
const preflightNoGo = async () => ({ codigo: 2 });
const tudoOk = { perfilId: "a15", adb: adbComAparelho, existePerfil: () => true, preflight: preflightGo };

test("lerDispositivosAdb separa serial e estado da saída do adb devices, sem linha de cabeçalho", () => {
  const saida = "List of devices attached\nSERIAL-A\tdevice\nSERIAL-B\tunauthorized\n\n";
  assert.deepEqual(lerDispositivosAdb(saida), [
    { serial: "SERIAL-A", estado: "device" },
    { serial: "SERIAL-B", estado: "unauthorized" },
  ]);
  assert.deepEqual(lerDispositivosAdb("List of devices attached\n\n"), []);
});

test("lerCodigoPreflight só aceita 0, 1 ou 2 de um JSON legível; o resto é NO-GO", () => {
  assert.equal(lerCodigoPreflight('{"codigo":0}'), 0);
  assert.equal(lerCodigoPreflight('{"alvo":"a15","codigo":1}'), 1);
  assert.equal(lerCodigoPreflight('{"codigo":2}'), 2);
  assert.equal(lerCodigoPreflight(""), 2);
  assert.equal(lerCodigoPreflight("lixo sem JSON"), 2);
  assert.equal(lerCodigoPreflight('{"codigo":9}'), 2);
  assert.equal(lerCodigoPreflight('{"sem":"codigo"}'), 2);
});

test("preflightPelaCli: processo que sai com 1 sem JSON (erro de import) vira NO-GO, não GO com avisos", async () => {
  const pasta = mkdtempSync(join(tmpdir(), "wizard-t79-"));
  const quebrado = join(pasta, "quebrado.mjs");
  writeFileSync(quebrado, 'import "./nao-existe.mjs";\n');
  const r = await preflightPelaCli("a15", quebrado);
  assert.equal(r.codigo, 2);
});

test("preflightPelaCli: processo que devolve codigo 1 em JSON vira GO com avisos", async () => {
  const pasta = mkdtempSync(join(tmpdir(), "wizard-t79-"));
  const aviso = join(pasta, "aviso.mjs");
  writeFileSync(aviso, 'console.log(JSON.stringify({ codigo: 1 }));\nprocess.exit(1);\n');
  const r = await preflightPelaCli("a15", aviso);
  assert.equal(r.codigo, 1);
});

test("perfilId indefinido é recusado sem consultar arquivo", async () => {
  let consultou = false;
  const plano = await planejarWizard({ ...tudoOk, perfilId: undefined, existePerfil: () => { consultou = true; return true; } });
  assert.equal(plano.passos.find(p => p.id === "perfil").estado, "bloqueado");
  assert.equal(consultou, false);
});

test("sem aparelho pelo adb: passo adb bloqueado e diz o que você faz (cabo e depuração USB)", async () => {
  const plano = await planejarWizard({ ...tudoOk, adb: adbSemAparelho });
  const passo = plano.passos.find(p => p.id === "adb");
  assert.equal(passo.estado, "bloqueado");
  assert.match(passo.voce, /cabo/);
  assert.match(passo.voce, /depuração/i);
});

test("aparelho não autorizado: passo adb bloqueado com o motivo da autorização", async () => {
  const plano = await planejarWizard({ ...tudoOk, adb: adbNaoAutorizado });
  const passo = plano.passos.find(p => p.id === "adb");
  assert.equal(passo.estado, "bloqueado");
  assert.match(passo.motivo, /autoriz/i);
});

test("aparelho offline não conta como pronto: passo adb bloqueado com o estado", async () => {
  const plano = await planejarWizard({ ...tudoOk, adb: adbOffline });
  const passo = plano.passos.find(p => p.id === "adb");
  assert.equal(passo.estado, "bloqueado");
  assert.match(passo.motivo, /offline/);
});

test("adb que não roda não vira 'sem aparelho': o motivo diz que o adb falhou", async () => {
  const plano = await planejarWizard({ ...tudoOk, adb: adbFalhou });
  const passo = plano.passos.find(p => p.id === "adb");
  assert.equal(passo.estado, "bloqueado");
  assert.match(passo.motivo, /adb não rodou: adb: comando não encontrado/);
  assert.doesNotMatch(passo.voce, /cabo/);
});

test("perfil ausente: passo perfil bloqueado e o preflight nem roda", async () => {
  let rodou = false;
  const plano = await planejarWizard({ ...tudoOk, existePerfil: () => false, preflight: async () => { rodou = true; return { codigo: 0 }; } });
  assert.equal(plano.passos.find(p => p.id === "perfil").estado, "bloqueado");
  assert.equal(rodou, false);
});

test("id de perfil com caminho (../) é recusado antes de qualquer leitura de arquivo", async () => {
  let consultou = false;
  const plano = await planejarWizard({ ...tudoOk, perfilId: "../segredo", existePerfil: () => { consultou = true; return true; } });
  assert.equal(plano.passos.find(p => p.id === "perfil").estado, "bloqueado");
  assert.equal(consultou, false);
});

test("preflight 0 (GO) e 2 (NO-GO): apps e setup liberados só no GO", async () => {
  const go = await planejarWizard({ ...tudoOk, preflight: preflightGo });
  assert.equal(go.passos.find(p => p.id === "setup").estado, "pronto");
  assert.equal(go.passos.find(p => p.id === "apps").estado, "pronto");
  const nogo = await planejarWizard({ ...tudoOk, preflight: preflightNoGo });
  assert.equal(nogo.passos.find(p => p.id === "setup").estado, "bloqueado");
  assert.equal(nogo.passos.find(p => p.id === "apps").estado, "bloqueado");
});

test("preflight 1 (GO com avisos): preflight vira aviso e apps e setup seguem, na mesma regra", async () => {
  const plano = await planejarWizard({ ...tudoOk, preflight: preflightAviso });
  assert.equal(plano.passos.find(p => p.id === "preflight").estado, "aviso");
  assert.equal(plano.passos.find(p => p.id === "apps").estado, "pronto");
  assert.equal(plano.passos.find(p => p.id === "setup").estado, "pronto");
});

test("cada passo diz o que você faz e o que o script faz", async () => {
  const plano = await planejarWizard({ ...tudoOk, adb: adbSemAparelho });
  assert.ok(plano.passos.length >= 5, "adb, perfil, preflight, apps e setup");
  for (const passo of plano.passos) {
    assert.ok(passo.voce && passo.voce.length > 0, `${passo.id}: falta o que você faz`);
    assert.ok(passo.script && passo.script.length > 0, `${passo.id}: falta o que o script faz`);
  }
});

test("sem o seu OK nada é instalado, mesmo com tudo GO", async () => {
  let instalou = 0;
  await planejarWizard({ ...tudoOk, instalar: async () => { instalou += 1; }, confirmado: false });
  assert.equal(instalou, 0);
});

test("com o seu OK, instala cada app da lista uma vez, e só depois do preflight GO", async () => {
  const nomes = [];
  await planejarWizard({ ...tudoOk, instalar: async (app) => { nomes.push(app.nome); }, confirmado: true });
  assert.deepEqual(nomes, ["Termux", "Termux:Boot"]);
  const semPreflight = [];
  await planejarWizard({ ...tudoOk, preflight: preflightNoGo, instalar: async (app) => { semPreflight.push(app.nome); }, confirmado: true });
  assert.deepEqual(semPreflight, []);
});

test("texto do plano traz cada passo com estado, o que você faz e o que o script faz", async () => {
  const plano = await planejarWizard({ ...tudoOk, adb: adbSemAparelho });
  const texto = formatarPlanoTexto(plano);
  for (const passo of plano.passos) {
    assert.match(texto, new RegExp(passo.id));
  }
  assert.match(texto, /Você:/);
  assert.match(texto, /script:/);
});

test("o plano fala com quem instala: nenhum passo, em nenhum estado, cita uma pessoa específica", async () => {
  const cenarios = [tudoOk, { ...tudoOk, adb: adbSemAparelho }, { ...tudoOk, adb: adbFalhou }, { ...tudoOk, existePerfil: () => false },
    { ...tudoOk, preflight: preflightAviso }, { ...tudoOk, preflight: preflightNoGo }, { ...tudoOk, perfilId: "../x" }];
  for (const c of cenarios) {
    const texto = formatarPlanoTexto(await planejarWizard(c));
    assert.doesNotMatch(texto, /Ryan/i);
  }
});

test("adb com estado com espaço (no permissions) é lido inteiro e bloqueia o passo com o estado", async () => {
  assert.deepEqual(lerDispositivosAdb("List of devices attached\nSERIAL-C\tno permissions (user: u0_a1)\n"),
    [{ serial: "SERIAL-C", estado: "no permissions (user: u0_a1)" }]);
  const plano = await planejarWizard({ ...tudoOk, adb: adbDispositivos("no permissions (user: u0_a1)") });
  const passo = plano.passos.find(p => p.id === "adb");
  assert.equal(passo.estado, "bloqueado");
  assert.match(passo.motivo, /no permissions/);
});

test("preflight com aviso ou NO-GO manda ver o relatório pelo comando do próprio preflight", async () => {
  for (const preflight of [preflightAviso, preflightNoGo]) {
    const plano = await planejarWizard({ ...tudoOk, preflight });
    const passo = plano.passos.find(p => p.id === "preflight");
    assert.match(passo.voce, /preflight\.mjs --perfil a15/);
  }
});

test("setup não promete um comando que o wizard não mostra", async () => {
  const plano = await planejarWizard(tudoOk);
  const setup = plano.passos.find(p => p.id === "setup");
  assert.doesNotMatch(setup.voce, /quando eu mostrar/);
  assert.match(setup.script, /não executa nada/);
});

test("preflightPelaCli passa --perfil e --json: sem o par certo o processo cai em NO-GO", async () => {
  const pasta = mkdtempSync(join(tmpdir(), "wizard-t79-"));
  const eco = join(pasta, "eco.mjs");
  writeFileSync(eco, 'const a = process.argv.slice(2);\nconst ok = a.includes("--json") && a[a.indexOf("--perfil") + 1] === "a15";\nconsole.log(JSON.stringify({ codigo: ok ? 0 : 9 }));\n');
  assert.equal((await preflightPelaCli("a15", eco)).codigo, 0);
  assert.equal((await preflightPelaCli("outro", eco)).codigo, 2);
});

test("CLI sem --perfil sai com código 2 (uso errado) e não chega ao adb", async () => {
  const codigo = await new Promise(resolver => execFile(process.execPath, [WIZARD], { timeout: 20000 },
    (erro) => resolver(erro ? erro.code : 0)));
  assert.equal(codigo, 2);
});

test("Termux e Termux:Boot vêm da mesma fonte: F-Droid ou GitHub, nunca a Play Store", async () => {
  const { APPS } = await import("../wizard.mjs");
  for (const app of APPS) assert.match(app.fonte, /F-Droid ou GitHub/, app.nome);
  assert.match(APPS.find(a => a.nome === "Termux:Boot").fonte, /mesma fonte/);
});

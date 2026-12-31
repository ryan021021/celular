import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, copyFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { resolverAparelho } from "../aparelho-padrao.mjs";
import { parseArgs as argsDoColetor } from "../../server/adb-coletor.mjs";

// T151: regra única do aparelho padrão. Explícito vence; sem explícito, o único perfil com status "online_server".
// Zero ou mais de um -> erro que pede o aparelho e lista os perfis (nunca chuta).
// Revisão de segurança: quem ESCREVE no aparelho ou no servidor exige o id explícito (exigirExplicito / -ExigirExplicito);
// o padrão automático vale só para conectar/espelhar/status (connect.ps1) e para o reaplicar -SoConferir (só lê).
// Rodar com: node --test tools/lib/test/aparelho-padrao.test.mjs  (só pastas de fixture e programas falsos; nada de adb nem ssh real)
const raiz = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
// tools/debug é só do repositório interno; sem a pasta, os guardas dela não se aplicam. Os outros scripts têm de existir.
const publicado = rel => !rel.startsWith("tools/debug/") || existsSync(join(raiz, "tools", "debug"));
const CLI = join(raiz, "tools", "lib", "aparelho-padrao.mjs");
const COMMON = join(raiz, "tools", "common.ps1");
const EXIGE = /o padr(ã|a)o online_server n(ã|a)o vale aqui/;

function pasta(perfis) {
  const dir = mkdtempSync(join(tmpdir(), "t151-perfis-"));
  for (const [id, status] of Object.entries(perfis)) {
    writeFileSync(join(dir, `${id}.json`), JSON.stringify({ id, name: `Aparelho ${id}`, brand: "X", status, serial: `FALSO-${id}`, network: { ip: "192.0.2.9", ssh_port: 8022, ssh_user: "u_falso" } }));
  }
  writeFileSync(join(dir, "_template.json"), JSON.stringify({ id: "modelo", status: "online_server" })); // modelo não conta
  writeFileSync(join(dir, "schema.json"), JSON.stringify({ title: "schema", properties: {} }));
  return dir;
}
const UM = () => pasta({ velho: "aposentado", srv: "online_server", reserva: "reserve_hardware" });
const ZERO = () => pasta({ velho: "aposentado", reserva: "reserve_hardware" });
const DOIS = () => pasta({ srv1: "online_server", srv2: "online_server" });

// Roda um trecho PowerShell com o common.ps1 carregado. Devolve { ok, saida }.
function psCmd(trecho) {
  const cmd = `. '${COMMON}'; try { ${trecho} } catch { Write-Output ('ERRO: ' + $_.Exception.Message); exit 3 }`;
  const r = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", cmd], { encoding: "utf8" });
  return { ok: r.status === 0, saida: (r.stdout + r.stderr).trim() };
}
const ps = (explicito, dir, extra = "") => psCmd(`Resolve-DeviceId -Explicito '${explicito}' -PastaPerfis '${dir}' ${extra}`);

// ----- regra em node -----
test("node: sem explícito e um único online_server -> devolve esse perfil", () => {
  assert.equal(resolverAparelho({ pastaPerfis: UM() }), "srv");
});

test("node: explícito vence o online_server", () => {
  assert.equal(resolverAparelho({ explicito: "velho", pastaPerfis: UM() }), "velho");
});

test("node: nenhum online_server -> erro que pede o aparelho e lista os perfis", () => {
  assert.throws(() => resolverAparelho({ pastaPerfis: ZERO() }), e => /^nenhum perfil/.test(e.message) && /-Device <id>/.test(e.message) && /reserva/.test(e.message) && /velho/.test(e.message) && !/modelo/.test(e.message));
});

test("node: dois online_server -> erro, não escolhe nenhum", () => {
  assert.throws(() => resolverAparelho({ pastaPerfis: DOIS() }), e => /mais de um/.test(e.message) && /srv1/.test(e.message) && /srv2/.test(e.message));
});

test("node: explícito com caminho ou caractere estranho é recusado (também com exigirExplicito)", () => {
  assert.throws(() => resolverAparelho({ explicito: "..\\a15", pastaPerfis: UM() }), /inválido/);
  assert.throws(() => resolverAparelho({ explicito: "../a15", pastaPerfis: UM(), exigirExplicito: true }), /inválido/);
});

test("node: perfil com JSON quebrado dá erro com o nome do arquivo (não é ignorado)", () => {
  const dir = UM();
  writeFileSync(join(dir, "quebrado.json"), "{ nao e json");
  assert.throws(() => resolverAparelho({ pastaPerfis: dir }), /quebrado\.json/);
});

test("node: exigirExplicito sem id -> erro mesmo com um único online_server, listando os perfis", () => {
  assert.throws(() => resolverAparelho({ pastaPerfis: UM(), exigirExplicito: true }), e => EXIGE.test(e.message) && /srv/.test(e.message) && /reserva/.test(e.message) && !/modelo/.test(e.message));
  assert.equal(resolverAparelho({ explicito: "srv", pastaPerfis: UM(), exigirExplicito: true }), "srv");
});

test("CLI: imprime o id e sai 0; sem resolver sai 1 com o erro em stderr; --exigir recusa o padrão", () => {
  const ok = spawnSync(process.execPath, [CLI, "--pasta", UM()], { encoding: "utf8" });
  assert.equal(ok.status, 0);
  assert.equal(ok.stdout.trim(), "srv");
  const exp = spawnSync(process.execPath, [CLI, "--pasta", UM(), "--perfil", "reserva"], { encoding: "utf8" });
  assert.equal(exp.stdout.trim(), "reserva");
  const erro = spawnSync(process.execPath, [CLI, "--pasta", DOIS()], { encoding: "utf8" });
  assert.equal(erro.status, 1);
  assert.equal(erro.stdout, "");
  assert.match(erro.stderr, /srv1/);
  const exigir = spawnSync(process.execPath, [CLI, "--pasta", UM(), "--exigir", "--perfil", ""], { encoding: "utf8" });
  assert.equal(exigir.status, 1);
  assert.equal(exigir.stdout, "");
  assert.match(exigir.stderr, EXIGE);
  const exigirComId = spawnSync(process.execPath, [CLI, "--pasta", UM(), "--exigir", "--perfil", "velho"], { encoding: "utf8" });
  assert.equal(exigirComId.stdout.trim(), "velho");
});

// ----- regra em PowerShell (common.ps1) -----
test("PowerShell: Resolve-DeviceId segue a mesma regra (1, explícito, 0, 2, inválido)", () => {
  assert.deepEqual(ps("", UM()), { ok: true, saida: "srv" });
  assert.deepEqual(ps("velho", UM()), { ok: true, saida: "velho" });
  const zero = ps("", ZERO());
  assert.equal(zero.ok, false);
  assert.match(zero.saida, /ERRO: nenhum perfil/);
  assert.match(zero.saida, /-Device <id>/);
  assert.match(zero.saida, /reserva/);
  assert.doesNotMatch(zero.saida, /modelo/);
  const dois = ps("", DOIS());
  assert.equal(dois.ok, false);
  assert.match(dois.saida, /srv1/);
  assert.equal(ps("..\\a15", UM()).ok, false);
  assert.equal(ps("..\\a15", UM(), "-ExigirExplicito").ok, false);
});

test("PowerShell: JSON quebrado é erro com o nome do arquivo", () => {
  const dir = UM();
  writeFileSync(join(dir, "quebrado.json"), "{ nao e json");
  const r = ps("", dir);
  assert.equal(r.ok, false);
  assert.match(r.saida, /quebrado\.json/);
});

test("PowerShell: -ExigirExplicito sem id dá erro mesmo com um único online_server", () => {
  const r = ps("", UM(), "-ExigirExplicito");
  assert.equal(r.ok, false);
  assert.match(r.saida, EXIGE);
  assert.match(r.saida, /srv/);
  assert.deepEqual(ps("srv", UM(), "-ExigirExplicito"), { ok: true, saida: "srv" });
});

test("PowerShell: Select-WriteDevice exige o id, mostra perfil e serial e só aceita o padrão com -PermitirPadrao", () => {
  const dir = UM();
  const sem = psCmd(`Select-WriteDevice -Device '' -PastaPerfis '${dir}' | Out-Null`);
  assert.equal(sem.ok, false);
  assert.match(sem.saida, EXIGE);
  const com = psCmd(`$a = Select-WriteDevice -Device 'velho' -PastaPerfis '${dir}'; Write-Output ('ID=' + $a.Id + ' SERIAL=' + $a.Serial)`);
  assert.equal(com.ok, true);
  assert.match(com.saida, /\[aparelho\] Aparelho velho \(perfil velho\), serial FALSO-velho/);
  assert.match(com.saida, /ID=velho SERIAL=FALSO-velho/);
  const serial = psCmd(`$a = Select-WriteDevice -Device 'velho' -Serial 'OUTRO' -PastaPerfis '${dir}'; Write-Output ('SERIAL=' + $a.Serial)`);
  assert.match(serial.saida, /SERIAL=OUTRO/);
  const padrao = psCmd(`$a = Select-WriteDevice -Device '' -PermitirPadrao -PastaPerfis '${dir}'; Write-Output ('ID=' + $a.Id)`);
  assert.match(padrao.saida, /ID=srv/);
  const naoExiste = psCmd(`Select-WriteDevice -Device 'fantasma' -PastaPerfis '${dir}' | Out-Null`);
  assert.equal(naoExiste.ok, false);
  assert.match(naoExiste.saida, /perfil 'fantasma' nao encontrado/);
});

// ----- adb-coletor (envia ao servidor): id obrigatório e validado -----
test("adb-coletor: sem --perfil é erro mesmo havendo online_server; explícito validado", () => {
  assert.throws(() => argsDoColetor([]), EXIGE);
  assert.throws(() => argsDoColetor(["--teste"]), EXIGE);
  assert.equal(argsDoColetor(["--perfil", "a15"]).perfil, "a15");
  assert.throws(() => argsDoColetor(["--perfil", "../a15"]), /inválido/);
});

// ----- guardas de texto -----
const ler = rel => readFileSync(join(raiz, rel), "utf8");
for (const arq of ["tools/connect/connect.ps1", "tools/server/deploy.ps1", "tools/server/reaplicar-ajustes.ps1", "tools/debug/aplicar_tweaks_ocultos.ps1", "tools/debug/reativar_apps_essenciais.ps1"].filter(publicado)) {
  test(`${arq} não tem a13 como padrão`, () => {
    assert.doesNotMatch(ler(arq), /\$Device\s*=\s*"a13"/);
  });
}
test("connect.ps1 (conectar/espelhar/status) aceita o padrão: Resolve-DeviceId sem -ExigirExplicito", () => {
  assert.match(ler("tools/connect/connect.ps1"), /try \{ \$Device = Resolve-DeviceId \$Device \}/);
});
// Os de tools/debug não rodam nem em cópia (o adb-guard bloqueia, com razão): a linha de escolha é conferida no texto.
for (const arq of ["tools/debug/aplicar_tweaks_ocultos.ps1", "tools/debug/reativar_apps_essenciais.ps1"].filter(publicado)) {
  test(`${arq} carrega o common.ps1 e exige o id (Select-WriteDevice sem -PermitirPadrao)`, () => {
    const t = ler(arq);
    assert.ok(t.includes('. "$PSScriptRoot\\..\\common.ps1"\ntry { $alvo = Select-WriteDevice -Device $Device -Serial $Serial }'));
    assert.doesNotMatch(t, /PermitirPadrao/);
  });
}
test("backup.sh e adb-coletor.mjs não têm a13 como padrão", () => {
  assert.doesNotMatch(ler("tools/server/backup.sh"), /SERVER_DEVICE:-a13/);
  assert.doesNotMatch(ler("tools/server/adb-coletor.mjs"), /perfil:\s*"a13"/);
});
for (const bat of ["CONECTAR_SSH.bat", "ESPELHAR_TELA.bat", "PAINEL_CENTRAL.bat", "INSTALAR_SERVIDOR.bat"]) {
  test(`${bat} não fixa o a13`, () => {
    assert.doesNotMatch(ler(bat), /-Device a13|DEVICE=a13|A13/i);
  });
}
test("INSTALAR_SERVIDOR.bat: sem argumento lista os perfis e pergunta o id; instala só pelo wizard (que pede s/N), com o id entre aspas", () => {
  const t = ler("INSTALAR_SERVIDOR.bat");
  assert.match(t, /set \/p "DEVICE=/);
  assert.match(t, /dir \/b "%~dp0profiles\\\*\.json"/);
  // T153: o deploy só roda pelo wizard --instalar (pergunta "Instalar agora? (s/N)" e chama deploy.ps1 -Device <id>)
  const linhas = t.split(/\r?\n/).filter(l => !/^\s*rem\b/i.test(l));
  assert.equal(linhas.filter(l => /deploy\.ps1/.test(l)).length, 0, "o .bat não chama o deploy direto");
  const chamadas = linhas.filter(l => /wizard\.mjs/.test(l));
  assert.ok(chamadas.some(l => /--instalar "!DEVICE!"/.test(l)), "instala pelo wizard com o id entre aspas");
  assert.ok(chamadas.some(l => /--novo-perfil "!DEVICE!"/.test(l)), "oferece criar um perfil novo");
  const permitidas = [
    /^node "%~dp0tools\\install\\wizard\.mjs" --instalar "!DEVICE!"\s*$/,
    /^node "%~dp0tools\\install\\wizard\.mjs" --novo-perfil "!DEVICE!" --usuario "!USUARIO!" --hostkey "!HOSTKEY!"\s*$/,
  ];
  for (const l of chamadas) assert.ok(permitidas.some(re => re.test(l)), `chamada fora do formato: ${l}`);
  // T153: o perfil novo pede o usuário (whoami) e a host key (linha do ssh-keygen) e só depois instala
  assert.match(t, /set \/p "USUARIO=/);
  assert.match(t, /set \/p "HOSTKEY=/);
  assert.match(t, /whoami/);
  assert.match(t, /ssh-keygen -lf \$PREFIX\/etc\/ssh\/ssh_host_ed25519_key\.pub/);
  // valor herdado do ambiente não pode entrar no perfil: zera antes de perguntar
  assert.ok(t.indexOf('set "USUARIO="') >= 0 && t.indexOf('set "USUARIO="') < t.indexOf('set /p "USUARIO='));
  assert.ok(t.indexOf('set "HOSTKEY="') >= 0 && t.indexOf('set "HOSTKEY="') < t.indexOf('set /p "HOSTKEY='));
  const iNovo = t.indexOf('wizard.mjs" --novo-perfil'), iInstalar = t.indexOf('wizard.mjs" --instalar');
  assert.ok(iNovo < iInstalar && /if errorlevel 1/.test(t.slice(iNovo, iInstalar)), "perfil novo com erro não segue para a instalação");
  // id, usuário e host key digitados com aspas, & ou | não podem virar comando: só expansão atrasada
  assert.match(t, /setlocal EnableDelayedExpansion/);
  assert.doesNotMatch(t, /%DEVICE%|%USUARIO%|%HOSTKEY%/);
});
test("perfil de exemplo não vira aparelho padrão sozinho; copiado para profiles/, vira", () => {
  const exemplo = JSON.parse(ler("profiles/exemplos/samsung_a15.json"));
  assert.equal(resolverAparelho({ pastaPerfis: pasta({ velho: "aposentado", meu: exemplo.status }) }), "meu");
  assert.throws(() => resolverAparelho({ pastaPerfis: pasta({ velho: "aposentado" }) }));
});

// ----- scripts de verdade, numa cópia do projeto com perfis de fixture e programas falsos -----
// adb falso (ADB=...) e ssh falso no PATH: mesmo que a regra quebre, nada chega a um aparelho de verdade.
function projeto(arqs, perfis) {
  const proj = mkdtempSync(join(tmpdir(), "t151-proj-"));
  for (const rel of arqs) { mkdirSync(dirname(join(proj, rel)), { recursive: true }); copyFileSync(join(raiz, rel), join(proj, rel)); }
  mkdirSync(join(proj, "profiles"));
  const fonte = pasta(perfis);
  for (const id of Object.keys(perfis)) copyFileSync(join(fonte, `${id}.json`), join(proj, "profiles", `${id}.json`));
  const bin = join(proj, "bin-falso");
  mkdirSync(bin);
  writeFileSync(join(bin, "adb.cmd"), "@echo off\r\necho adb falso %*\r\nexit /b 1\r\n");
  writeFileSync(join(bin, "ssh.cmd"), "@echo off\r\necho ssh falso\r\nexit /b 1\r\n");
  writeFileSync(join(bin, "ssh"), "#!/bin/sh\necho ssh falso\nexit 1\n", { mode: 0o755 });
  const env = { ...process.env, ADB: join(bin, "adb.cmd"), PATH: `${bin};${process.env.PATH}`, HOME: mkdtempSync(join(tmpdir(), "t151-home-")) };
  return { proj, env };
}
function rodarPs(arq, perfis, args) {
  const { proj, env } = projeto([arq, "tools/common.ps1"], perfis);
  const r = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(proj, arq), ...args], { encoding: "utf8", timeout: 60000, windowsHide: true, env });
  return { status: r.status, saida: r.stdout + r.stderr };
}
const UM_SRV = { velho: "aposentado", srv: "online_server" };

test("connect.ps1 sem -Device e sem online_server para com o erro da regra", () => {
  const r = rodarPs("tools/connect/connect.ps1", { velho: "aposentado" }, []);
  assert.notEqual(r.status, 0);
  assert.match(r.saida, /nenhum perfil com status online_server/);
});

test("connect.ps1 -Mode WifiADB (muda o adbd do aparelho) exige -Device explícito mesmo havendo um online_server", () => {
  const r = rodarPs("tools/connect/connect.ps1", UM_SRV, ["-Mode", "WifiADB"]);
  assert.notEqual(r.status, 0);
  assert.match(r.saida, /ADB Wi-Fi muda o aparelho/);
  assert.doesNotMatch(r.saida, /Ativando ADB sobre TCP/);
});

test("deploy.ps1 sem -Device sai com erro mesmo havendo um online_server", () => {
  const r = rodarPs("tools/server/deploy.ps1", UM_SRV, ["-Step", "Check", "-DryRun"]);
  assert.notEqual(r.status, 0);
  assert.match(r.saida, EXIGE);
});

test("deploy.ps1 valida o -Device explícito e mostra o perfil escolhido", () => {
  const ruim = rodarPs("tools/server/deploy.ps1", UM_SRV, ["-Device", "..\\srv", "-Step", "Check", "-DryRun"]);
  assert.notEqual(ruim.status, 0);
  assert.match(ruim.saida, /invalido/);
  const bom = rodarPs("tools/server/deploy.ps1", UM_SRV, ["-Device", "srv", "-Step", "Check", "-DryRun"]);
  assert.match(bom.saida, /\[aparelho\] Aparelho srv \(perfil srv\)/);
});

test("reaplicar-ajustes.ps1 sem -Device sai com erro mesmo havendo um online_server", () => {
  const r = rodarPs("tools/server/reaplicar-ajustes.ps1", UM_SRV, []);
  assert.notEqual(r.status, 0);
  assert.match(r.saida, EXIGE);
});

test("reaplicar-ajustes.ps1 -SoConferir (só lê) aceita o padrão e mostra perfil e serial", () => {
  const r = rodarPs("tools/server/reaplicar-ajustes.ps1", UM_SRV, ["-SoConferir"]);
  assert.match(r.saida, /\[aparelho\] Aparelho srv \(perfil srv\), serial FALSO-srv/);
});

function rodarBackup(perfis, extraEnv, args = []) {
  const { proj, env } = projeto(["tools/server/backup.sh", "tools/lib/aparelho-padrao.mjs"], perfis);
  const r = spawnSync("bash", [join(proj, "tools", "server", "backup.sh").replace(/\\/g, "/"), ...args], { encoding: "utf8", timeout: 60000, windowsHide: true, env: { ...env, SERVER_DEVICE: "", ...extraEnv } });
  return { status: r.status, saida: r.stdout + r.stderr };
}

test("backup.sh sem SERVER_DEVICE sai com erro mesmo havendo um online_server", () => {
  const r = rodarBackup(UM_SRV, {});
  assert.notEqual(r.status, 0);
  assert.match(r.saida, EXIGE);
});

test("backup.sh valida o SERVER_DEVICE explícito", () => {
  const r = rodarBackup(UM_SRV, { SERVER_DEVICE: "../srv" });
  assert.notEqual(r.status, 0);
  assert.match(r.saida, /inválido/);
});

// T153: perfil novo do wizard pode nascer com network.ip null (o achador acha o IP na hora, provando a host key).
test("deploy.ps1 aceita perfil com network.ip null: em -DryRun mostra que o IP vem do achador; sem ssh_user continua recusando", () => {
  const { proj, env } = projeto(["tools/server/deploy.ps1", "tools/common.ps1"], { srv: "novo" });
  const arq = join(proj, "profiles", "srv.json");
  const perfil = JSON.parse(readFileSync(arq, "utf8"));
  writeFileSync(arq, JSON.stringify({ ...perfil, network: { ...perfil.network, ip: null } }));
  const rodar = () => spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(proj, "tools/server/deploy.ps1"), "-Device", "srv", "-Step", "Check", "-DryRun"], { encoding: "utf8", timeout: 60000, windowsHide: true, env });
  const r = rodar();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /IP sera achado na hora/);
  writeFileSync(arq, JSON.stringify({ ...perfil, network: { ...perfil.network, ip: null, ssh_user: "" } }));
  const sem = rodar();
  assert.notEqual(sem.status, 0);
  assert.match(sem.stdout + sem.stderr, /sem network\.ssh_user/);
});

// T153 (M1): com host key no perfil, deploy sem prova do achador não fala com o IP do perfil (accept-new confiaria em qualquer um).
test("deploy.ps1 com host key no perfil e achador sem prova para antes do ssh", () => {
  const { proj, env } = projeto(["tools/server/deploy.ps1", "tools/common.ps1"], { srv: "novo" });
  const arq = join(proj, "profiles", "srv.json");
  const perfil = JSON.parse(readFileSync(arq, "utf8"));
  writeFileSync(arq, JSON.stringify({ ...perfil, network: { ...perfil.network, ssh_hostkey_sha256: "SHA256:" + "A".repeat(43) } }));
  const r = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(proj, "tools/server/deploy.ps1"), "-Device", "srv", "-Step", "Check"], { encoding: "utf8", timeout: 60000, windowsHide: true, env });
  assert.notEqual(r.status, 0);
  assert.match(r.stdout + r.stderr, /achador nao provou a host key/);
  assert.doesNotMatch(r.stdout + r.stderr, /ssh falso/);
});

// T153 (N1): sem node no PATH o achador não roda; com host key no perfil isso também é "sem prova".
test("deploy.ps1 com host key no perfil e sem node no PATH para antes do ssh", () => {
  const { proj, env } = projeto(["tools/server/deploy.ps1", "tools/common.ps1"], { srv: "novo" });
  const arq = join(proj, "profiles", "srv.json");
  const perfil = JSON.parse(readFileSync(arq, "utf8"));
  writeFileSync(arq, JSON.stringify({ ...perfil, network: { ...perfil.network, ssh_hostkey_sha256: "SHA256:" + "A".repeat(43) } }));
  const ps = join(process.env.SystemRoot || "C:\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const semNode = { ...env, PATH: join(proj, "bin-falso") };
  const r = spawnSync(ps, ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(proj, "tools/server/deploy.ps1"), "-Device", "srv", "-Step", "Check"], { encoding: "utf8", timeout: 60000, windowsHide: true, env: semNode });
  assert.notEqual(r.status, 0);
  assert.match(r.stdout + r.stderr, /sem o node no PATH/);
  assert.doesNotMatch(r.stdout + r.stderr, /ssh falso/);
});

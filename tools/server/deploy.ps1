[CmdletBinding()]
param(
    [string]$Device = "",
    [ValidateSet("Check", "Push", "Install", "Start", "Test", "Health", "All")]
    [string]$Step = "All",
    [switch]$DryRun
)
# Envia server/ para o celular e instala o servidor 24/7 (Termux + server-box).
# Le IP/porta/usuario/chave de profiles/<Device>.json. Cada passo pode rodar sozinho.
#   .\deploy.ps1 -Step Check          -> so testa a conexao
#   .\deploy.ps1                      -> tudo, na ordem
#   .\deploy.ps1 -DryRun              -> mostra os comandos sem executar

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
# T151: o deploy escreve no aparelho -> -Device obrigatorio e validado (o padrao online_server nao vale aqui).
. (Join-Path $root "tools\common.ps1")
try { $Device = Resolve-DeviceId $Device -ExigirExplicito } catch { Write-Host "[ERRO] $($_.Exception.Message)" -ForegroundColor Red; exit 1 }
$profilePath = Join-Path $root "profiles\$Device.json"
if (-not (Test-Path $profilePath)) { Write-Host "[ERRO] Perfil nao encontrado: $profilePath" -ForegroundColor Red; exit 1 }
$dev = Get-Content $profilePath -Raw | ConvertFrom-Json
$net = $dev.network
if (-not $net -or -not $net.ssh_user) { Write-Host "[ERRO] Perfil '$Device' sem network.ssh_user." -ForegroundColor Red; exit 1 }
# T153: o perfil novo do wizard pode vir com network.ip null; o achador (abaixo) acha o IP provando a host key.
Write-Host "[aparelho] $($dev.name) (perfil $Device), serial $(if ($dev.serial) { $dev.serial } else { '(sem serial no perfil)' })" -ForegroundColor Cyan

# T80: network.ip e so uma dica. O achador (cache, perfil, adb, varredura) confere a chave de host publica do perfil e devolve o IP atual.
# Em -DryRun nao toca na rede. Se nao achar, segue com o IP do perfil e o erro aparece no passo de SSH.
if (-not $DryRun -and $net.ssh_hostkey_sha256 -and -not (Get-Command node -ErrorAction SilentlyContinue)) {
    # T153 (N1): sem node o achador nao roda; com host key no perfil, sem prova = nada de ssh.
    Write-Host "[ERRO] Perfil '$Device' tem host key, mas o achador nao roda sem o node no PATH. Instale o Node.js e rode de novo. Nada foi enviado." -ForegroundColor Red
    exit 1
}
if (-not $DryRun -and (Get-Command node -ErrorAction SilentlyContinue)) {
    $prevEap = $ErrorActionPreference; $ErrorActionPreference = "Continue"
    $achado = & node (Join-Path $root "tools\lib\achar-aparelho.mjs") --perfil $Device 2>$null
    $achadoCodigo = $LASTEXITCODE; $ErrorActionPreference = $prevEap
    if ($achadoCodigo -eq 0 -and $achado -match '^\d{1,3}(\.\d{1,3}){3}$') {
        if ("$achado" -ne "$($net.ip)") { Write-Host "[achar] IP atual: $achado (o perfil diz $($net.ip))" -ForegroundColor Yellow }
        $net.ip = "$achado"
    } elseif ($net.ssh_hostkey_sha256) {
        # T153 (M1): com host key no perfil, so vale o IP provado; o ssh com accept-new confiaria em qualquer maquina naquele IP.
        Write-Host "[ERRO] O achador nao provou a host key do perfil '$Device' (celular na Wi-Fi? sshd ligado? host key certa?). Nada foi enviado." -ForegroundColor Red
        exit 1
    } else { Write-Host "[AVISO] Nao achei o aparelho pelo achador; usando o IP do perfil ($($net.ip))." -ForegroundColor Yellow }
}
if (-not $net.ip) {
    if ($DryRun) { $net | Add-Member -NotePropertyName ip -NotePropertyValue "<ip>" -Force; Write-Host "[achar] O IP sera achado na hora pelo achador (perfil sem network.ip)." -ForegroundColor Yellow }
    else { Write-Host "[ERRO] Perfil '$Device' sem network.ip e o achador nao encontrou o aparelho (Wi-Fi ligada? cabo? host key do perfil certa?)." -ForegroundColor Red; exit 1 }
}

$port = if ($net.ssh_port) { $net.ssh_port } else { 8022 }
$key = $net.ssh_key -replace '^~', $env:USERPROFILE
$target = "$($net.ssh_user)@$($net.ip)"
$sshOpts = @("-o", "ConnectTimeout=5", "-o", "StrictHostKeyChecking=accept-new", "-i", $key, "-p", $port)

function Run($exe, [string[]]$argv) {
    Write-Host "  > $exe $($argv -join ' ')" -ForegroundColor DarkGray
    if ($DryRun) { return }
    & $exe @argv
    if ($LASTEXITCODE -ne 0) { throw "$exe falhou (codigo $LASTEXITCODE)" }
}
function Remote([string]$cmd) { Run "ssh" ($sshOpts + @($target, $cmd)) }

function Step-Check {
    Write-Host "[1/5] Testando SSH em $($net.ip):$port ..." -ForegroundColor Cyan
    Remote "echo conectado: `$(whoami) em `$(uname -m); node --version"
}
function Step-Push {
    Write-Host "[2/5] Enviando server/termux, server/agentops, server/discovery e o painel (git) ..." -ForegroundColor Cyan
    Remote "mkdir -p ~/servidor/logs ~/servidor/panel"
    $scpOpts = @("-o", "StrictHostKeyChecking=accept-new", "-i", $key, "-P", $port, "-r")
    # agentops: so o codigo; a fila (agentops-data) e o token ficam fora da pasta e nao sao tocados (achado G1)
    Run "scp" ($scpOpts + @((Join-Path $root "server\termux"), (Join-Path $root "server\agentops"), "${target}:servidor/"))
    # T74: server/discovery/detect.mjs com conferencia de sha256 (o painel precisa dele para /api/v1/capabilities). Antes do push, que reinicia o painel.
    Run "bash" @((Join-Path $PSScriptRoot "sync-discovery.sh"), $target, "$port", ($key.Replace([char]92, '/')))
    # Painel vai por git, nunca por scp (scp por cima estragaria o .git do celular)
    $repo = Join-Path $root "server\panel\server-box"
    Remote "cd ~/servidor/panel && { [ -d server-box/.git ] || git clone -q https://github.com/felipenalves/server-box.git server-box; } && cd server-box && git config receive.denyCurrentBranch updateInstead && { git switch -q celular 2>/dev/null || git switch -q -c celular; }"
    Run "git" @("-C", $repo, "push", "-f", "ssh://${target}:$port/~/servidor/panel/server-box", "celular")
}
function Step-Install {
    Write-Host "[3/5] Instalando pacotes, boot e cron ..." -ForegroundColor Cyan
    Remote "cd ~/servidor/termux && sed -i 's/\r$//' *.sh crontab.example && sh setup.sh"
    Remote "cp ~/servidor/termux/boot.sh ~/.termux/boot/boot.sh && chmod +x ~/.termux/boot/boot.sh && cp ~/servidor/termux/start-services.sh ~/servidor/termux/watchdog.sh ~/servidor/termux/netguard.mjs ~/servidor/"
    Remote "cp ~/servidor/termux/git-hooks/post-receive ~/servidor/panel/server-box/.git/hooks/post-receive && chmod +x ~/servidor/panel/server-box/.git/hooks/post-receive"
    # Acrescenta as linhas do projeto SEM apagar crons que ja existem
    Remote "(crontab -l 2>/dev/null | grep -v 'servidor/watchdog.sh' | grep -v 'servidor/netguard.mjs' | grep -v 'servidor/logs/clean.log'; grep -v '^#' ~/servidor/termux/crontab.example) | crontab -"
    Write-Host "  ! Abra o app Termux:Boot uma vez no celular (so precisa 1 vez)." -ForegroundColor Yellow
}
function Step-Start {
    Write-Host "[4/5] Subindo o painel ..." -ForegroundColor Cyan
    Remote "sh ~/servidor/start-services.sh; sleep 2; SVDIR=`$PREFIX/var/service sv status server-box"
}
function Step-Test {
    Write-Host "[5/5] Rodando testes do server-box no celular ..." -ForegroundColor Cyan
    # T84: com `| tail` o codigo de saida era o do tail (sempre 0) e teste reprovado virava [PRONTO]. A saida vai para um arquivo, guardo o codigo do node, mostro o final e devolvo o codigo.
    Remote "mkdir -p ~/servidor/logs && cd ~/servidor/panel/server-box && { timeout 180 node --test test/*.test.mjs > ~/servidor/logs/deploy-tests-pc.log 2>&1; r=`$?; tail -n 8 ~/servidor/logs/deploy-tests-pc.log; exit `$r; }"
}
function Step-Health {
    Write-Host "[ok?] Checando /health ..." -ForegroundColor Cyan
    Remote "curl -sf -m 3 http://127.0.0.1:8080/health && echo && crontab -l"
    Write-Host "  Painel: http://$($net.ip):8080" -ForegroundColor Green
}

try {
    switch ($Step) {
        "Check"   { Step-Check }
        "Push"    { Step-Push }
        "Install" { Step-Install }
        "Start"   { Step-Start }
        "Test"    { Step-Test }
        "Health"  { Step-Health }
        "All"     { Step-Check; Step-Push; Step-Install; Step-Start; Step-Test; Step-Health }
    }
    Write-Host "[PRONTO] $Step concluido." -ForegroundColor Green
} catch {
    Write-Host "[FALHOU] $_" -ForegroundColor Red
    Write-Host "Dica: sem Wi-Fi? rode 'adb forward tcp:$port tcp:$port' e troque network.ip para 127.0.0.1 temporariamente." -ForegroundColor Yellow
    exit 1
}

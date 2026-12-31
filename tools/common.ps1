# Funcoes compartilhadas dos scripts em tools/. Uso: . "$PSScriptRoot\..\common.ps1"
# Texto sem acentos de proposito: o PowerShell 5.1 le .ps1 sem BOM como ANSI.

# Ao ser carregado com ".", $PSScriptRoot aqui dentro e a pasta tools/.
$script:RaizProjeto = Split-Path -Parent $PSScriptRoot

# Procura o adb.exe, nesta ordem: $env:ADB, PATH, SDK do Android, scrcpy instalado pelo WinGet.
function Find-Adb {
    if ($env:ADB -and (Test-Path $env:ADB)) { return (Resolve-Path $env:ADB).Path }

    $cmd = Get-Command adb -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }

    $candidatos = @()
    foreach ($sdk in @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT, (Join-Path $env:LOCALAPPDATA "Android\Sdk"))) {
        if ($sdk) { $candidatos += Join-Path $sdk "platform-tools\adb.exe" }
    }
    foreach ($c in $candidatos) { if (Test-Path $c) { return $c } }

    # scrcpy do WinGet traz o proprio adb; pega a versao mais nova instalada.
    $winget = Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Packages"
    if (Test-Path $winget) {
        $achado = Get-ChildItem -Path $winget -Filter adb.exe -Recurse -ErrorAction SilentlyContinue |
            Where-Object { $_.FullName -like "*scrcpy*" } |
            Sort-Object FullName -Descending | Select-Object -First 1
        if ($achado) { return $achado.FullName }
    }
    return $null
}

# Lista os aparelhos em estado "device" (ignora offline/unauthorized).
function Get-AdbDevices([string]$Adb) {
    & $Adb devices 2>$null | Select-Object -Skip 1 |
        Where-Object { $_ -match "^(\S+)\s+device\b" } |
        ForEach-Object { $Matches[1] }
}

# Devolve o perfil de profiles/ cujo serial bate, ou $null.
function Get-ProfileBySerial([string]$Serial) {
    $dir = Join-Path $script:RaizProjeto "profiles"
    foreach ($f in Get-ChildItem -Path $dir -Filter *.json -ErrorAction SilentlyContinue) {
        if ($f.Name -like "_*") { continue }
        try { $p = Get-Content $f.FullName -Raw | ConvertFrom-Json } catch { continue }
        if ($p.serial -and $p.serial -eq $Serial) { return $p }
    }
    return $null
}

# Aparelho padrao (T151). Mesma regra de tools/lib/aparelho-padrao.mjs:
#   1. o id explicito (-Device) sempre vence (so a-z, 0-9, _ e -);
#   2. sem explicito: o UNICO perfil de profiles/ com "status": "online_server".
#   Zero ou mais de um -> erro (throw) que pede -Device <id> e lista os perfis. Nunca chuta.
#   -ExigirExplicito: para quem ESCREVE no aparelho ou no servidor, sem id e erro mesmo com um unico online_server.
function Resolve-DeviceId([string]$Explicito = "", [string]$PastaPerfis = (Join-Path $script:RaizProjeto "profiles"), [switch]$ExigirExplicito) {
    $pedido = "$Explicito".Trim()
    if ($pedido) {
        if ($pedido -cnotmatch '^[a-z0-9_-]{1,32}$') { throw "id de aparelho invalido: '$pedido' (use so a-z, 0-9, _ e -)" }
        return $pedido
    }
    $dica = "informe o aparelho (-Device <id>, --perfil <id> ou SERVER_DEVICE=<id>)"
    $perfis = @()
    foreach ($f in Get-ChildItem -Path $PastaPerfis -Filter *.json -ErrorAction Stop | Sort-Object Name) {
        if ($f.Name -like "_*" -or $f.Name -eq "schema.json") { continue }
        try { $p = Get-Content $f.FullName -Raw | ConvertFrom-Json } catch { throw "perfil $($f.Name) com JSON invalido: $($_.Exception.Message)" }
        $perfis += [pscustomobject]@{ Id = $f.BaseName; Status = "$($p.status)" }
    }
    $lista = ($perfis | ForEach-Object { if ($_.Status) { "$($_.Id) ($($_.Status))" } else { "$($_.Id) (sem status)" } }) -join ", "
    if (-not $lista) { $lista = "nenhum" }
    if ($ExigirExplicito) { throw "este comando altera o aparelho ou o servidor e o padrao online_server nao vale aqui; $dica. Perfis: $lista" }
    $servidores = @($perfis | Where-Object { $_.Status -ceq "online_server" })
    if ($servidores.Count -eq 1) { return $servidores[0].Id }
    $motivo = if ($servidores.Count -eq 0) { "nenhum perfil com status online_server" } else { "mais de um perfil com status online_server" }
    throw "$motivo; $dica. Perfis: $lista"
}

# Escolhe o aparelho de um script que ESCREVE pelo ADB (T151). Exige -Device (so -PermitirPadrao aceita o online_server,
# para modos que so leem), le o perfil, pega o serial (o -Serial dado vence) e MOSTRA perfil e serial antes de qualquer escrita.
# Devolve @{ Id; Serial; Name }. Erros viram throw com mensagem clara.
function Select-WriteDevice([string]$Device = "", [string]$Serial = "", [switch]$PermitirPadrao, [string]$PastaPerfis = (Join-Path $script:RaizProjeto "profiles")) {
    $id = Resolve-DeviceId -Explicito $Device -PastaPerfis $PastaPerfis -ExigirExplicito:(-not $PermitirPadrao)
    $arq = Join-Path $PastaPerfis "$id.json"
    if (-not (Test-Path $arq)) { throw "perfil '$id' nao encontrado em $PastaPerfis" }
    try { $p = Get-Content $arq -Raw | ConvertFrom-Json } catch { throw "perfil $id.json com JSON invalido: $($_.Exception.Message)" }
    $s = if ($Serial) { $Serial } else { "$($p.serial)" }
    if (-not $s) { throw "perfil $id sem serial (passe -Serial)" }
    Write-Host "[aparelho] $($p.name) (perfil $id), serial $s" -ForegroundColor Cyan
    return [pscustomobject]@{ Id = $id; Serial = $s; Name = "$($p.name)" }
}

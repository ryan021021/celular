@echo off
setlocal EnableDelayedExpansion
chcp 65001 >nul
title INSTALAR SERVIDOR 24/7 NO CELULAR
rem T151: instalar escreve no aparelho -> o id do perfil tem de ser informado (nada de aparelho padrao automatico)
rem O id so e lido com !DEVICE! (expansao atrasada): aspas, & ou | digitados nao viram comando; o wizard valida o formato.
rem T153: instala pelo wizard (adb, perfil, preflight, plano, pergunta s/N, deploy, como desfazer). Teste sem mudar nada: wizard --instalar <id> --sim
where node >nul 2>&1
if errorlevel 1 (
    echo [ERRO] Node.js nao encontrado. Instale o Node.js LTS e abra este arquivo de novo.
    pause
    exit /b 1
)
set "DEVICE=%~1"
if defined DEVICE goto instalar
echo Perfis em profiles\ (use o nome sem .json):
dir /b "%~dp0profiles\*.json" | findstr /v /b /c:"_" /c:"schema.json"
echo Aparelho novo? Deixe em branco e tecle Enter para criar o perfil lendo o celular ligado no cabo.
set /p "DEVICE=Id do aparelho: "
if defined DEVICE goto instalar
set /p "DEVICE=Id do perfil novo (a-z, 0-9 e _): "
if not defined DEVICE (
    echo [ERRO] nenhum aparelho informado.
    pause
    exit /b 1
)
rem O perfil nasce com a identidade presa: usuario do Termux e host key ed25519 (o wizard extrai o SHA256: da linha colada).
set "USUARIO="
set "HOSTKEY="
echo No Termux do celular, rode: whoami
set /p "USUARIO=Usuario que ele mostrou (u0_a e um numero): "
echo No Termux do celular, rode: ssh-keygen -lf $PREFIX/etc/ssh/ssh_host_ed25519_key.pub
set /p "HOSTKEY=Cole a linha inteira que ele mostrou: "
if not defined USUARIO (
    echo [ERRO] usuario do Termux nao informado.
    pause
    exit /b 1
)
if not defined HOSTKEY (
    echo [ERRO] host key nao informada.
    pause
    exit /b 1
)
node "%~dp0tools\install\wizard.mjs" --novo-perfil "!DEVICE!" --usuario "!USUARIO!" --hostkey "!HOSTKEY!"
if errorlevel 1 (
    pause
    exit /b 1
)
:instalar
node "%~dp0tools\install\wizard.mjs" --instalar "!DEVICE!"
pause

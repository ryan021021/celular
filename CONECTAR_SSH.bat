@echo off
chcp 65001 >nul
title CONECTAR SSH - SERVIDOR ANDROID
powershell -ExecutionPolicy Bypass -File "%~dp0tools\connect\connect.ps1" -Mode SSH
pause

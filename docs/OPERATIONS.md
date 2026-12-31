# Operação

> Vale para qualquer aparelho com perfil em `profiles/<id>.json`. `<ip>`, `<usuario>` e o remoto de deploy vêm do perfil (`network.ip`, `network.ssh_user`, `deploy.remote`). O servidor padrão é o perfil com `status: online_server` (hoje o A15; o A13 morreu em 02/12 e ficou como perfil aposentado).

Serviços no servidor (todos no runit, voltam sozinhos em ~1 s se caírem e sobem no boot em ~73 s):

| Serviço | Porta | Log |
|---|---|---|
| `sshd` | 8022 | `$PREFIX/var/log/sv/sshd` |
| `crond` | — | `$PREFIX/var/log/sv/crond` |
| `server-box` (painel) | 8080 | `~/servidor/logs/server-box/current` |
| `alertas` (ntfy) | — | `~/servidor/logs/alertas/current` |
| `agentops` | 8090 | `~/servidor/logs/agentops/current`, eventos em `~/servidor/agentops-data/events.jsonl` |
| `sftp` | 8023 | `~/servidor/logs/sftp/current` |

## Comandos
| Tarefa | Comando |
|---|---|
| Estado dos serviços (servidor) | `SVDIR=$PREFIX/var/service sv status sshd crond server-box alertas agentops sftp` |
| Login do Claude Code no servidor | `ssh -t -p 8022 <usuario>@<ip> claude` → `/login` → abrir o link no PC |
| Estado do AgentOps (PC) | `curl -H "Authorization: Bearer <token admin>" http://<ip>:8090/api/state` |
| Criar tarefa | `curl -H "Authorization: Bearer <token>" -H "Content-Type: application/json" -d '{"profile":"leitura","prompt":"..."}' http://<ip>:8090/api/tasks` |
| Kill switch | `POST /api/pause` (liga) · `POST /api/resume` (desliga) |
| Cancelar / repetir | `POST /api/tasks/<id>/cancel` · `POST /api/tasks/<id>/retry` |
| Worker do PC (teste) | `node tools/worker/worker.mjs --dry-run` |
| Worker do PC (de verdade) | `node tools/worker/worker.mjs` (gasta uso das contas Claude/Hermes do PC) |
| Backup cifrado + prova de restauração | `SERVER_DEVICE=<id> bash tools/server/backup.sh` (Git Bash) |
| Deploy do painel | `git push <remoto do perfil> celular` em `server/panel/server-box` (testes + rollback automático) |

O token admin fica em `~/servidor/agentops.token` no servidor: leia por SSH quando precisar, não guarde em arquivo do projeto.
Recuperação de desastre: `reports/2026-10-18/disaster-recovery.md` (agora inclui agentops e sftp no backup).

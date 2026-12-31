# Como contribuir

Obrigado pelo interesse. Este projeto transforma celulares Android em servidores de casa e precisa continuar **universal** (qualquer aparelho por perfil) e **seguro** (nada exposto, nada pessoal no repositório).

## Antes de abrir um PR

1. **Teste primeiro.** Código novo ou correção de bug vem com o teste que falhava antes. Rode por arquivo: `node --test <arquivo.test.mjs>`. Teste que nunca falha não conta: quebre o código de propósito e veja o teste ficar vermelho.
2. **Nada de aparelho real nos testes.** Use adb, ssh e rede falsos. Fixture com IP privado fictício (`192.168.50.x`), usuário fictício (`u0_a` seguido de um número inventado) e chave gerada só para o teste, marcada com `trava:chave-descartavel`.
3. **Nada pessoal.** Sem serial, IP, usuário do Termux, host key, caminho do seu usuário ou e-mail. Seus perfis (`profiles/<id>.json`) ficam fora do git; use `profiles/exemplos/` como modelo.
4. **Nada que escreva no aparelho sem o nome dele.** Script que muda o celular exige `-Device <id>` e mostra o perfil e o serial antes.
5. **Português do Brasil** nos textos, mensagens e comentários.

## Onde fica o quê

| Pasta | O quê |
|---|---|
| `server/termux/` | o que roda no celular: setup, boot, watchdog, serviços runit |
| `server/agentops/`, `server/discovery/` | fila de tarefas e detecção do aparelho |
| `tools/install/` | assistente de instalação e preflight |
| `tools/server/` | deploy, backup e ajustes pelo PC |
| `tools/connect/` | SSH, espelhamento e menu |
| `tools/lib/` | regras comuns (aparelho padrão, achador de IP) |
| `profiles/` | schema, modelo e exemplos de perfil |

## Branch e commit

- Um assunto por branch (`fix/ssh-porta`, `docs/instalar`) e por pull request. A `main` só recebe por PR, sem reescrever histórico.
- Mensagem em português: o assunto, dois-pontos e o que mudou. Exemplo: `Deploy: confere a host key antes de copiar`.
- Fica fora do git: seu perfil, `.env`, chave, log, backup e o que a máquina gera. O `.gitignore` já cobre.

## Aparelho novo

Se você testou num aparelho que ainda não está na lista, abra uma issue com o resultado do preflight (`node tools/install/preflight.mjs --perfil <id>`), sem dados pessoais.

Veja também [Como acrescentar](docs/engineering/EXTENDING.md).

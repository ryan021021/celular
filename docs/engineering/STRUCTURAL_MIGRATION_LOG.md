# Registro da reorganização

31/12/2026. O repositório público passou a ter só o que serve a qualquer pessoa. Nenhum código em uso mudou de lugar.

| O quê | O que foi feito | Motivo |
|---|---|---|
| Quadro de tarefas, recados e regras internas dos agentes | saíram | coordenação interna |
| Perfis de aparelhos reais e relatórios por data | saíram | dados de aparelho e de rede; ficam `_template.json` e `exemplos/` |
| Ferramentas de resgate, ajuste fino e depuração | saíram | feitas para um aparelho só |
| `tools/qa/` | ficou só a regressão e o que ela usa | o resto era do processo interno |
| Guia de instalação, perfis de exemplo e assistente | entraram | qualquer aparelho |
| `tools/qa/sh-do-git.mjs` | foi para `tools/lib/` | três pastas usam |
| `tools/server/adb-coletor.test.mjs` | foi para `tools/server/test/` | teste mora em `test/` |
| `docs/README.md`, estrutura, modelos de issue e de PR | novos | achar e contribuir |

O histórico do git não foi reescrito: os commits antigos continuam lá.

## Em aberto

- O painel tem repositório próprio e não vem junto.
- A licença ainda não foi escolhida.

# Como acrescentar

| Quero acrescentar | Mexo em | O teste que cobra |
|---|---|---|
| **Aparelho** | nada no código: `node tools/install/wizard.mjs --novo-perfil <id>` cria o perfil lendo o celular | `tools/qa/perfis.mjs` confere com o schema |
| **Campo no perfil** | `profiles/schema.json`, `_template.json` e os exemplos | `tools/qa/test/perfis.test.mjs` |
| **Serviço no celular** | `server/termux/sv/<nome>/run` e o nome na lista de `setup.sh`. Se o vigia deve religar, também em `watchdog.sh`; se o modo pessoal deve parar, em `modo-pessoal.sh` | `server/termux/test/` |
| **Tipo de agente na fila** | um perfil em `server/agentops/profiles.json`, com ferramentas, prazo e tentativas. A tarefa cita o perfil e nunca leva comando livre | `server/agentops/test/agentops.test.mjs` |
| **Jeito novo de rodar um agente** | `server/agentops/adapters.mjs` | `server/agentops/test/agentops.test.mjs` |
| **Coisa a detectar no aparelho** | `server/discovery/detect.mjs`, com um exemplo de leitura em `fixtures/` | `server/discovery/test/detect.test.mjs` |
| **Ferramenta do PC** | `tools/<assunto>/`, com teste em `test/`. Se duas ferramentas usam, `tools/lib/` | `tools/qa/test/estrutura.test.mjs` |
| **Regra do repositório** | `tools/qa/regras.mjs` | `tools/qa/test/regras.test.mjs` |

Todo arquivo novo entra em `tools/publicar/lista.json`. Pasta nova entra também em [Estrutura do repositório](REPOSITORY_STRUCTURE.md).

Antes do pull request, rode o que a CI roda:

```
node tools/qa/regressao.mjs --paineis ""
```

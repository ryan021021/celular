# Estrutura do repositório

Uma regra só: **o que roda no celular fica em `server/`; o que roda no PC, em `tools/`.**
`tools/qa/test/estrutura.test.mjs` cobra o que está aqui.

```
*.bat              os quatro atalhos de duplo clique; só chamam tools/
profiles/          schema, modelo e exemplos de perfil; o seu perfil fica fora do git
server/termux/     preparo, partida, vigia e serviços do runit (sv/)
server/agentops/   fila de tarefas dos agentes
server/discovery/  detecção do aparelho
tools/install/     assistente de instalação e preflight
tools/connect/     SSH, espelhamento e menu
tools/server/      deploy, backup e ajustes
tools/diag/        diagnóstico
tools/worker/      executor de tarefas no PC
tools/lib/         regras comuns às ferramentas
tools/qa/          a regressão que a CI roda
tools/publicar/    exportação pública, com trava de dados pessoais
docs/              um documento por assunto; engineering/ para quem mantém
```

```mermaid
flowchart LR
  bat["*.bat"] --> tools
  subgraph PC
    tools["tools/"] --> lib["tools/lib"]
    tools --> perfil["profiles/"]
  end
  tools -- "SSH ou ADB" --> server
  subgraph Celular
    server["server/termux"] --> agentops["server/agentops"]
    server --> discovery["server/discovery"]
  end
```

## Regras

1. **Raiz fechada.** Atalho novo só se a pessoa for dar dois cliques nele.
2. **`server/` funciona sozinho.** O celular recebe essa pasta sem `tools/`. Ferramenta do PC pode usar `server/`; o contrário, só o que
   é do PC e tem alternativa.
3. **Uma pasta de `tools/` não importa de outra.** O que é comum fica em `tools/lib/`. Nada importa em círculo.
4. **Arquivo com até 450 linhas.** Passou disso, divida por assunto.
5. **Teste ao lado do código**, em `test/`, com nome `<arquivo>.test.mjs`. Aparelho, ssh e rede sempre falsos.
6. **Nomes** em minúsculas; documento de assunto em maiúsculas.
7. **Config da pessoa fora do git:** perfil em `profiles/<id>.json`, segredo no PC ou no celular.
8. **Nada pessoal.** `tools/publicar/trava.mjs` barra serial, IP, usuário, chave e e-mail.
9. **Arquivo novo** entra também em `tools/publicar/lista.json`, senão não sai na próxima exportação.

Para acrescentar algo, veja [Como acrescentar](EXTENDING.md).

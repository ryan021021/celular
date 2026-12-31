# Changelog

Formato: [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/).

## [Não lançado]

### Adicionado
- Instalação guiada: `node tools/install/wizard.mjs --novo-perfil <id>` cria o perfil lendo o aparelho pelo adb, e `--instalar <id>` mostra o plano, pede confirmação e faz o deploy. `--sim` simula. O `INSTALAR_SERVIDOR.bat` faz tudo isso com dois cliques.
- Guia de instalação do zero: [docs/INSTALAR.md](docs/INSTALAR.md).
- Perfis de exemplo em `profiles/exemplos/`.
- Exportação pública por lista branca com trava de dados pessoais (`tools/publicar/`).
- Índice de documentos, página de estrutura com regras cobradas por teste, modelos de issue e de PR, `.editorconfig`.

### Mudado
- Regras de dependência cobradas por teste: `server/` funciona sem `tools/`, uma ferramenta não depende de outra, nada em círculo e
  arquivo com até 450 linhas. [Como acrescentar](docs/engineering/EXTENDING.md) diz onde entra cada coisa nova.
- O repositório público tem só o que serve a qualquer aparelho. O que saiu e por quê: [registro da reorganização](docs/engineering/STRUCTURAL_MIGRATION_LOG.md).
- `.env` e chave SSH ficam fora do git mesmo se copiados para a pasta.
- O aparelho padrão é o único perfil com `status: online_server`, e não mais um aparelho fixo. Ele vale só para conectar e espelhar; tudo que escreve no celular exige o perfil pelo nome.
- A documentação de operação, rede, segurança e recuperação vale para qualquer aparelho, com `<ip>` e `<usuario>` vindos do perfil.

### Removido
- O Galaxy A13 como servidor padrão. O perfil dele ficou como `aposentado`.

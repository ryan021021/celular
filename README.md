# celular: servidor de casa num Android

Transforma um celular Android parado, inclusive com a tela quebrada, num servidor 24/7 da sua rede de casa, sem root e sem mensalidade de VPS. O celular roda o Termux, e o PC com Windows instala, conecta e cuida dele pelo cabo ou pela Wi-Fi.

## O que ele faz

- **Servidor 24/7 no Termux:** SSH por chave, serviços no runit que voltam sozinhos, subida no boot (Termux:Boot) e um watchdog a cada 5 minutos.
- **Painel web** com login, só no loopback, e alertas no celular (ntfy) para serviço caído, bateria, temperatura e backup atrasado.
- **Backup cifrado** para o PC, com prova de restauração.
- **Do PC:** espelhar e controlar a tela (scrcpy), terminal SSH, menu de métricas e deploy com teste e volta automática se algo falhar.
- **Qualquer aparelho por perfil:** cada celular é um `profiles/<id>.json`. O instalador cria o perfil lendo o aparelho e confere se ele serve antes de instalar.

## O que ele não faz

- Não abre porta para a internet. Fora de casa, o acesso é só pelo Tailscale (`tailscale serve --https`).
- Não precisa de root e não desliga proteções do Android.
- Não promete "todo Android": foi testado no Galaxy A15 (Android 16) e no Galaxy A13 (Android 14). O preflight diz se o seu aparelho serve.
- Não manda telemetria e não depende de conta ou serviço na nuvem.

## Este ou o Kraken Mesh?

Os dois fazem de um celular um servidor. Escolha pelo jeito de usar:

| | Este projeto | [Kraken Mesh](https://github.com/ryan021021/ryx-termux-toolkit) |
|---|---|---|
| Quem comanda | o PC com Windows, pelo cabo ou pela Wi-Fi | o próprio celular; o computador é opcional |
| Bom para | celular de tela quebrada, espelhar a tela, deploy e backup a partir do PC | loja de programas, agentes e bots de IA, vários celulares em rede |
| Feito em | Node.js, PowerShell e shell | Python, só com a biblioteca padrão |

São independentes: um não precisa do outro. Não instale os dois no mesmo celular, porque ambos cuidam do SSH e dos serviços.

## Comece aqui

1. Siga o guia **[docs/INSTALAR.md](docs/INSTALAR.md)**: requisitos, preparar o celular, criar o perfil e instalar.
2. Dê dois cliques em **`INSTALAR_SERVIDOR.bat`**. Ele mostra o plano, pergunta antes de mudar qualquer coisa e explica como desfazer.

Depois de instalado:

| Atalho | O quê |
|---|---|
| `CONECTAR_SSH.bat` | terminal do celular |
| `ESPELHAR_TELA.bat` | ver e controlar a tela |
| `PAINEL_CENTRAL.bat` | menu com métricas e ferramentas |

## Documentação

- [Instalar](docs/INSTALAR.md) · [Operação](docs/OPERATIONS.md) · [Arquitetura](docs/ARCHITECTURE.md)
- [Segurança](SECURITY.md) · [Modelo de segurança](docs/SECURITY_MODEL.md) · [Rede, arquivos e DNS](docs/NETWORK_DNS_FILES.md) · [Recuperação](docs/DISASTER_RECOVERY.md)
- [Todos os documentos](docs/README.md) · [Estrutura do repositório](docs/engineering/REPOSITORY_STRUCTURE.md)
- [Como contribuir](CONTRIBUTING.md) · [Mudanças](CHANGELOG.md)

## Créditos

O painel parte do [server-box](https://github.com/felipenalves/server-box) (MIT).

## Licença

Ainda não definida.

# Rede, DNS e arquivos

> Vale para qualquer aparelho com perfil em `profiles/<id>.json`. `<ip>`, `<usuario>` e o remoto de deploy vêm do perfil (`network.ip`, `network.ssh_user`, `deploy.remote`). O servidor padrão é o perfil com `status: online_server` (hoje o A15; o A13 morreu em 02/12 e ficou como perfil aposentado).

## Servidor de arquivos (SFTP) — funcionando
- Pasta: `~/shared` no servidor (permissão 700). Nada fora dela é acessível.
- Endereço: `sftp://<usuario>@<ip>:8023`, só com a chave `~/.ssh/a13_arquivos` do PC (nome histórico do arquivo).
- Host key (conferida pelo cabo USB): no perfil, campo `network.ssh_hostkey_sha256`.
- Serviço runit `sftp` (rclone 1.75.2); log em `~/servidor/logs/sftp/current`.
- Escuta só no IPv4 do Wi-Fi (descoberto ao iniciar). Se o IP do servidor mudar, reinicie o serviço (`sv restart sftp`); por isso vale reservar o IP no roteador. Pelo Tailscale o SFTP não responde até ser incluído.

| De onde | Como conectar |
|---|---|
| Windows (terminal) | `sftp -i %USERPROFILE%\.ssh\a13_arquivos -P 8023 <usuario>@<ip>` |
| Windows (WinSCP/FileZilla) | Protocolo SFTP, porta 8023, chave privada `a13_arquivos` (converter para .ppk no WinSCP) |
| Linux/macOS | `sftp -i ~/.ssh/a13_arquivos -P 8023 <usuario>@<ip>` |
| Android | App com SFTP (ex.: Material Files, Solid Explorer) importando a chave |

Testado: listar, baixar, enviar, nomes com espaço/acentos, 50 MB com SHA-256 igual; `cd ..`, `../` e caminho absoluto não saem da pasta; atalho para `~/servidor` não aparece; chave de admin é recusada.
Limites: 103 GB livres no aparelho; não há cota por pasta (Android sem root). Arquivos em `~/shared` **não** entram no backup cifrado (podem ser grandes): copie o que importa.

## Bloqueio de anúncios por DNS — bloqueado no servidor
Teste real no aparelho: escutar nas portas 53 e 853 dá `EACCES` (Android sem root não deixa apps usarem portas abaixo de 1024). As portas 5353/5354 funcionam, mas roteadores, Windows e o "DNS privado" do Android só falam com a porta 53/853. Portanto o A13 **não** pode ser o DNS da rede sem root.

Alternativas que funcionam (nenhuma aplicada; mexer no DNS do roteador é decisão do dono):
| Opção | Onde | Observação |
|---|---|---|
| DNS privado do Android com um provedor de bloqueio (ex.: AdGuard DNS, NextDNS) | Em cada celular | Sem instalar nada; testar num aparelho primeiro |
| DNS do roteador apontando para um provedor de bloqueio | Roteador | Vale para a casa toda; anotar o DNS antigo para voltar |
| Pi-hole / AdGuard Home no PC (Windows via WSL ou Docker) | PC | O PC precisa ficar ligado; se desligar, a rede perde DNS — sempre ter DNS secundário |

Bloqueio por DNS não pega anúncios servidos pelo mesmo domínio do conteúdo (ex.: parte dos anúncios de vídeo).

## IPv6
O servidor pode receber IPv6 público do provedor, por isso todos os serviços escutam só em IPv4 (T12). Conferido de novo em 02/12 no A15 (T13): por IPv6 só escuta o Syncthing (22000); 8022, 8023, 8443 e 6100 em IPv4, e 8080, 8090 e 8091 só no loopback. O 4G do A15 é só IPv4 (CGNAT). Num aparelho novo, confira com `adb shell netstat -ltn` (linhas `tcp6`).

## Acesso remoto
Tailscale: em andamento pelo Gemini (T9: APK instalado, tela de login aberta). Precisa do login do dono na conta Tailscale.

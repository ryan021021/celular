# Instalar o servidor num celular Android

Este guia transforma um Android com Termux num servidor 24/7 da sua rede de casa: SSH, painel, alertas e backup cifrado. Não precisa de root. O servidor não abre nenhuma porta para a internet.

> **Limites honestos.** Testado num Galaxy A15 (Android 16) e num Galaxy A13 (Android 14). Outros aparelhos devem funcionar se passarem no preflight, mas ainda não foram testados. Este projeto não promete "todo Android".

## 1. O que você precisa

**No PC (Windows 10 ou 11):**
- [Node.js](https://nodejs.org) LTS.
- adb e scrcpy. O `winget install Genymobile.scrcpy` traz os dois.
- [Git para Windows](https://git-scm.com), que traz o Git Bash usado pelo backup.
- Uma chave SSH. Se ainda não tiver: `ssh-keygen -t ed25519` (aceite o caminho padrão).

**No celular:**
- Bateria boa e carregador. Ele vai ficar ligado na tomada.
- Wi-Fi da sua casa. Vale reservar o IP dele no roteador.

## 2. Preparar o celular (uma vez, à mão)

1. **Depuração USB:** em Configurações → Sobre o telefone, toque 7 vezes em "Número da versão". Depois ative Opções do desenvolvedor → Depuração USB. Ligue o cabo e aceite o aviso "Permitir depuração USB?".
2. **Termux e Termux:Boot:** instale os dois da mesma fonte, F-Droid ou GitHub. A versão da Play Store está velha e não serve. Abra o Termux:Boot uma vez.
3. **Tire o Termux da otimização de bateria** (Configurações → Apps → Termux → Bateria → Sem restrições).
4. **SSH com a sua chave.** No PC, rode:
   ```powershell
   adb push $env:USERPROFILE\.ssh\id_ed25519.pub /sdcard/Download/pc.pub
   ```
   Depois, no Termux:
   ```sh
   pkg update && pkg install openssh
   termux-setup-storage
   mkdir -p ~/.ssh && cat ~/storage/downloads/pc.pub >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys
   sed -i 's/^#\?PasswordAuthentication.*/PasswordAuthentication no/' $PREFIX/etc/ssh/sshd_config
   grep -q "^PasswordAuthentication no" $PREFIX/etc/ssh/sshd_config || echo "PasswordAuthentication no" >> $PREFIX/etc/ssh/sshd_config
   pkill sshd; sshd
   whoami
   ssh-keygen -lf $PREFIX/etc/ssh/ssh_host_ed25519_key.pub
   ```
   A linha do `PasswordAuthentication` desliga o login por senha antes de o `sshd` subir: só entra quem tem a sua chave.
   Anote as duas respostas, que vão para o perfil:
   - o `whoami` mostra o seu usuário no Termux (`u0_a` seguido de um número);
   - o `ssh-keygen -lf` mostra a impressão digital da chave de host, numa linha como `256 SHA256:<...> (ED25519)`. Ela prova que o PC está falando com o seu celular, e não com outro aparelho da rede.

## 3. Criar o perfil do aparelho

Com o celular no cabo, rode no PC, na pasta do projeto:

```powershell
node tools/install/wizard.mjs --novo-perfil meu_celular --usuario <usuario> --hostkey "<linha do ssh-keygen>"
```

Troque `<usuario>` pelo seu `whoami` e, em `--hostkey`, cole a linha inteira do `ssh-keygen -lf` (ou só o `SHA256:<...>`). O `INSTALAR_SERVIDOR.bat` pergunta os dois quando você cria um perfil novo por ele.

O assistente só lê o aparelho pelo adb (modelo, fabricante, serial, arquitetura e o IP do Wi-Fi) e cria `profiles/meu_celular.json` a partir de `profiles/exemplos/generico.json`, já com o usuário e a host key. Se o adb não mostrar o IP, ele grava `null`, e o achador (`tools/lib/achar-aparelho.mjs`) procura o celular na rede e confere a host key antes de usar. Ele não sobrescreve perfil que já existe. O perfil fica só no seu PC, porque o `.gitignore` não deixa perfis pessoais entrarem no git.

O `--instalar` recusa perfil incompleto (usuário `u0_aXXX`, `<preencher>` ou host key ausente) e diz o que falta.

## 4. Instalar

Dê dois cliques em **`INSTALAR_SERVIDOR.bat`**, ou rode:

```powershell
node tools/install/wizard.mjs --instalar meu_celular
```

Nesta ordem, ele:
1. confere o adb e o perfil;
2. roda o **preflight** (`tools/install/preflight.mjs`), que diz GO, AVISO ou NO-GO para cada item, com o motivo e como corrigir;
3. mostra o **plano** do que vai fazer no celular;
4. pergunta **"Instalar agora? (s/N)"**: sem `s`, nada muda;
5. chama o deploy (`tools/server/deploy.ps1 -Device meu_celular`), que manda os arquivos por SSH, instala os pacotes, liga os serviços, roda os testes e confere o `/health`;
6. no fim, mostra **como desfazer**.

Para ver tudo sem mudar nada, use `--sim`.

## 5. Usar

| O quê | Como |
|---|---|
| Terminal do celular | `CONECTAR_SSH.bat` |
| Ver e controlar a tela | `ESPELHAR_TELA.bat` |
| Menu e métricas | `PAINEL_CENTRAL.bat` |
| Backup cifrado | `SERVER_DEVICE=meu_celular bash tools/server/backup.sh` (Git Bash) |

Os atalhos de conexão usam sozinhos o perfil com `status: online_server`. Tudo que escreve no celular (deploy, ajustes, backup, ADB Wi-Fi) exige o perfil pelo nome, de propósito.

Operação do dia a dia: [OPERATIONS.md](OPERATIONS.md). Recuperação: [DISASTER_RECOVERY.md](DISASTER_RECOVERY.md). Segurança: [SECURITY_MODEL.md](SECURITY_MODEL.md).

## Desfazer

- **Serviços:** no Termux, `sv down` em cada serviço de `$PREFIX/var/service` e apague `~/.termux/boot/boot.sh`.
- **Arquivos:** o servidor fica em `~/servidor/`. Apagar essa pasta remove o projeto e não toca nos seus arquivos.
- **Pacotes:** o setup instala pacotes comuns do Termux (openssh, nodejs, git e outros). Remova com `pkg uninstall` só se nada mais usar.
- **Celular:** desligar a depuração USB desfaz o acesso pelo cabo.

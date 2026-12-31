# Segurança

## Como reportar uma falha

Use o **reporte privado de vulnerabilidade** do GitHub (aba Security → "Report a vulnerability"). Não abra issue pública para falha de segurança. Diga o que acontece, como reproduzir e o que a pessoa que ataca ganha.

## O que o projeto protege

- **Nada exposto à internet por padrão.** Os serviços escutam só em IPv4, e o painel e as APIs internas só no loopback. O acesso de fora da casa é só por `tailscale serve --https`; Funnel e TCP passthrough são proibidos. Detalhes em [docs/SECURITY_MODEL.md](docs/SECURITY_MODEL.md) e [docs/NETWORK_DNS_FILES.md](docs/NETWORK_DNS_FILES.md).
- **SSH só por chave.** O guia de instalação desliga o login por senha, e a host key do celular fica presa no perfil: o achador de IP só aceita o aparelho cuja chave bate com a do perfil.
- **Escrever no aparelho exige o nome do perfil.** O aparelho padrão automático só serve para conectar e espelhar. Deploy, ajustes por ADB, backup e ADB Wi-Fi exigem `-Device <id>` ou `SERVER_DEVICE`.
- **Segredos fora do repositório.** Tokens, chave de backup e chaves SSH ficam no PC ou no celular, com permissão só do dono. O backup é cifrado.
- **Nada pessoal no código público.** A exportação pública (`tools/publicar/`) passa por uma trava que barra serial, IP, usuário, host key, chave pública e e-mail, inclusive os valores lidos dos seus próprios perfis.

## Limites honestos

- Sem root não há sandbox de kernel no Android: os serviços e agentes do Termux rodam com o mesmo usuário Linux. O isolamento é lógico.
- A rede de casa é tratada como confiável o bastante para o SSH por chave. Quem já controla a sua Wi-Fi e o seu PC está fora do modelo.
- Testado em poucos aparelhos. Veja os limites em [docs/INSTALAR.md](docs/INSTALAR.md).

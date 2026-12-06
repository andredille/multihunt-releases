# Publicação do MultiHunt

- Trabalhe no repositório `andredille/multihunt-releases` e na identidade de produção dos aplicativos. Não use `andredille/multihunt-beta` sem pedido explícito do proprietário.
- Toda atualização nova deve sair primeiro no canal `tester`, disponível apenas às contas marcadas como tester na administração do site. Uma versão geral requer um pedido explícito posterior do proprietário.
- Use quatro partes para a versão tester (por exemplo, `1.2.34.2`) e promova para uma versão de três partes maior (por exemplo, `1.2.35`). Assim, os testadores também recebem a versão geral após a promoção.
- Não envie os ramos `upload`, `upload-android`, `upload-linux` ou `upload-mac`, nem acione workflows de release geral, durante a fase tester.
- O arquivo `PRODUCTION_APPROVED` é a trava dos workflows gerais. Inclua-o no ramo de envio somente depois da liberação explícita do proprietário para aquela versão.
- Preserve os identificadores e a assinatura dos aplicativos de produção. Confira os códigos de versão Android, os manifests, os hashes e as rotas de atualização antes de publicar.
- Windows e Android já consultam o canal tester autenticado. A distribuição automática do tester para Mac e Linux depende de um shell com suporte a esse canal; até essa instalação, disponibilize o instalador de teste aos testadores sem publicar atualização geral.

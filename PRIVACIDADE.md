# Privacidade — Grana Clara

*Aviso de privacidade — 29 de dezembro de 2026 (v1 completa, Etapas 1–6).*

Este aviso explica, em linguagem simples, como o Grana Clara trata os seus
dados. Ele também está dentro do aplicativo, em **Mais → Privacidade e
LGPD**. Este documento não é uma garantia jurídica de conformidade.

## O que fica guardado, e onde

- Perfis, contas, lançamentos, categorias, regras de categorização,
  histórico de importações, recorrências e metas ficam salvos **neste
  aparelho/navegador** (IndexedDB).
- Preferências simples (tema, perfil ativo, última conta usada, aviso de
  instalação dispensado) ficam no armazenamento local do navegador, com
  chaves prefixadas por `grana-clara:`.
- **Não há login, conta, servidor próprio, anúncios, analytics,
  rastreamento nem cookies próprios** — por isso também não há banner de
  cookies. O aplicativo não faz chamadas de rede com os seus dados.
- Instalado como aplicativo (PWA), o service worker guarda em cache apenas
  os arquivos do próprio app (HTML, JS, CSS, ícones) para funcionar
  offline. **Dados financeiros nunca entram nesse cache.**

## Extratos, faturas e arquivos

- O arquivo de extrato ou fatura que você escolhe na aba **Importar** é
  lido **só neste aparelho** e não é enviado para lugar nenhum.
- Os dados só saem do aparelho quando **você** exporta ou compartilha
  algo: backup `.grana`, relatório em PDF ou planilha.
- O **backup não é criptografado** nesta versão e contém os dados
  financeiros em texto legível. Guarde o arquivo em lugar seguro, como
  você guardaria um extrato bancário.

## Perfil sem senha

O perfil local organiza os dados, não protege: quem tiver acesso ao
aparelho desbloqueado pode abrir o app e trocar de perfil. A proteção é o
bloqueio de tela do seu celular.

## Hospedagem

O aplicativo é publicado no GitHub Pages, que pode registrar tecnicamente
o endereço IP de quem visita a página, para fins de segurança da própria
hospedagem. Isso é diferente dos dados do app, que nunca são enviados ao
GitHub. Depois de instalado, o app funciona offline e nem essa visita
acontece.

## Seus direitos (LGPD)

Como os dados ficam só com você, os direitos de acesso, correção,
portabilidade e exclusão são exercidos direto no aplicativo:

- **Baixar meus dados** — em Mais → Privacidade e LGPD (ou Backup e
  restauração), gera o arquivo de backup completo `.grana`.
- **Corrigir** — qualquer lançamento, conta ou categoria pode ser editado
  ou excluído no próprio app.
- **Apagar todos os dados** — em Mais → Privacidade e LGPD, com
  confirmação digitando APAGAR. Apaga todos os perfis deste
  aparelho/navegador. Arquivos de backup já baixados não são apagados.

## Dúvidas e contato

Pelo canal público do projeto:
[github.com/nasc007/Grana-Clara/issues](https://github.com/nasc007/Grana-Clara/issues).
Não publique dados financeiros pessoais em mensagens públicas.

Se um dia houver login ou sincronização entre aparelhos, este aviso será
atualizado **antes** de a função ser ativada.

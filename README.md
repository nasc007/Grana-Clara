# Grana Clara 💚

Controle financeiro pessoal para celular: quanto entrou, quanto saiu e para
onde o dinheiro foi — com os dados guardados **no próprio aparelho**.

PWA mobile-first, sem login e sem servidor na v1, seguindo o mesmo padrão do
[Preço Certo](https://github.com/nasc007/Preco-Certo).

## Estado atual — v1 completa (Etapas 1–6)

- ✅ Perfil local sem login/senha: criar, trocar e editar; vários perfis no
  mesmo aparelho, cada um com dados separados
- ✅ Contas por perfil: corrente, poupança, cartão de crédito (fechamento,
  vencimento e limite), dinheiro e investimento — criar, editar e arquivar,
  com saldo inicial (pode ser negativo pelo botão ±, ex.: cheque especial/
fatura), cor e ícone; saldo atual calculado dos lançamentos pagos
- ✅ Lançamento rápido no botão **+**: receita, despesa e transferência entre
  contas, com valor, data, conta, categoria, descrição, tags, observação e
  situação pago/pendente (pendente fica fora do saldo até ser confirmado);
  todos os campos de valor têm máscara monetária ao digitar (digitar 123456
  mostra 1.234,56, como em app de banco)
- ✅ Editar e excluir lançamento (com confirmação); categorias prontas +
  criar/editar/arquivar categoria; escolha de categoria em seletor próprio (bottom sheet) com "Nova categoria" ali mesmo, sem sair da tela
- ✅ Lista do mês financeiro (respeita o dia de início do perfil), agrupada
  por dia, com busca e filtros por tipo, conta e categoria e totais de
  entradas/saídas/resultado do período visível
- ✅ Tela inicial: saudação pelo horário com nome/avatar do perfil, cartão
  do mês financeiro simplificado com navegação ‹ › (só entradas do mês,
  saldo em destaque com olho para ocultar/mostrar valores, barra de
  % consumido = despesas ÷ entradas e despesas do mês), cartão de
  cofrinhos (total guardado nas metas ativas), ações rápidas (nova despesa,
  nova entrada, metas), busca de lançamento por nome ou valor, cartões das
  maiores categorias do mês e, abaixo, os detalhes do mês (saldo no começo
  do mês, resultado, outros movimentos e saldo no fim do mês, comparação
  com o mês anterior e projeção dos pendentes) e o dashboard: gasto por
  categoria em barras, evolução acumulada, pendentes a vencer, contas e
  lançamentos recentes
- ✅ Aba Relatórios: padrão "Todos" (visão geral) com recortes à escolha —
  gastos com cartão, por categoria, por conta, só entradas, só saídas, Pix
  e transferências e pendentes — combinados com o período
  mês/trimestre/ano/personalizado; o recorte filtra totais, categorias,
  contas, evolução de 6 meses, maiores despesas e exportações, aparece no
  relatório e na exportação, e a última escolha fica lembrada no aparelho
  (sempre dá para voltar ao padrão); exportação em PDF (imprimir/salvar,
  tema claro) e planilha CSV para Excel, gerados no aparelho
- ✅ Tema Claro / Escuro / Automático e paleta arrojada azul-noite `#0B1020`,
  verde-lima `#A3E635`, violeta `#8B5CF6`
- ✅ Importação de extrato da Ailos/Viacredi em CSV (principal), PDF
  (alternativo, texto extraído no aparelho, sinal pela variação do saldo) e
  OFX, e do Nubank em OFX (parser OFX genérico, SGML ou XML, com detecção
  automática do formato; a direção vem do `TRNTYPE`, porque há OFX com
  valor sempre positivo, e a linha "SALDO ANTERIOR" vira saldo inicial, não
  lançamento), com prévia em três grupos — novos, já importados
  ignorados e duvidosos (manual equivalente, com opção de mesclar sem
  duplicar); no OFX a deduplicação usa o FITID estável do banco quando ele
  existe, então reimportar o mesmo arquivo ou um período maior sobreposto
  nunca duplica. Trava de sinais: se o saldo inicial/final do arquivo só
  fecha invertendo entradas e saídas, a prévia bloqueia e oferece inverter
  e conferir de novo, em vez de importar invertido em silêncio; importação
  já feita com sinal trocado se corrige desfazendo no histórico e
  reimportando o mesmo arquivo
- ✅ Importação da fatura do cartão de crédito em OFX (envelope
  `CCSTMTRS`, ex.: Nubank) e em PDF da fatura do cartão Ailos/Viacredi
  (único arquivo que o app da Ailos gera para o cartão; lançamentos em
  duas colunas, parcela `i/N` da fatura sem gerar série duplicada e
  conferência contra o total da fatura), para conta do tipo cartão: compra conta como
  despesa no mês da compra e aumenta a fatura/limite usado, estorno baixa
  a fatura, e o pagamento da fatura só baixa o saldo do cartão — não conta
  como receita, e o pagamento saindo da conta corrente também não conta
  como despesa de novo (sem dupla contagem); se o pagamento já foi
  registrado como transferência manual, a prévia oferece mesclar.
  Como o banco só exporta a fatura que já fechou, durante o mês as
  compras são lançadas pelo botão + na conta cartão (ou parcelado) e, ao
  importar a fatura fechada, caem como duvidoso para mesclar sem duplicar.
- ✅ Deduplicação por impressão digital + contagem de ocorrências: importar
  o extrato do mês inteiro toda semana nunca duplica valores; transações
  idênticas legítimas entram uma vez cada; edições do usuário em lançamento
  importado nunca são sobrescritas. A deduplicação cruza formatos do mesmo
  banco (CSV/PDF × OFX, onde documento/FITID e até a descrição variam):
  mesmo lançamento em outro formato cai como já importado ou duvidoso para
  decidir, nunca entra duplicado em silêncio; já importado com sinal
  trocado vira duvidoso e a mescla corrige o sinal. Se duplicados já
  entraram, "Limpar duplicados" na tela de importação mostra prévia por
  conta (quem fica, cópias marcadas, efeito no saldo) e só remove com
  confirmação — manual nunca vem pré-marcado
- ✅ Categorização automática por regras genéricas e regras aprendidas
  (trecho da descrição → categoria); Pix genérico sem contraparte cai na
  fila "a revisar" para categorizar, com aprendizado opcional
- ✅ Conferência de saldo pós-importação contra o saldo final do extrato
  (divergência é avisada, nunca corrigida em silêncio) e histórico de
  importações com desfazer (remove só o que aquela importação criou)
- ✅ Parcelas: lançar despesa/receita parcelada em N vezes (valor total ou
  por parcela, soma fechando os centavos na última), lançamentos mensais
  pendentes "descrição (i/N)" na conta escolhida (cartão inclusive);
  editar/excluir com escopo "só esta / esta e as próximas / todas"
- ✅ Recorrências semanal/mensal/anual (aluguel, salário, assinaturas) com
  início e fim opcional: geram ocorrências pendentes dos próximos 12 meses
  sem duplicar ao reabrir o app; pausar/retomar/encerrar e editar o valor
  futuro sem mexer no passado pago; marcar pendente como pago em um toque
  na lista e no dashboard, com projeção do mês (saldo + pendentes)
- ✅ Parcela/recorrência pendente que aparece no extrato importado cai como
  duvidoso na prévia e mescla sem duplicar, virando pago
- ✅ Metas com valor alvo, prazo e conta vinculada opcional: barra de
  progresso, quanto falta e ritmo necessário por mês; aporte com conta
  vinculada é transferência (não é receita nem despesa), sem conta
  vinculada é só registro de progresso; concluir/arquivar meta

- ✅ **PWA instalável e offline**: manifest com ícones gerados no build
  (sem binário versionado), service worker próprio com precache só do app
  shell (dados financeiros ficam no IndexedDB, nunca no cache), aviso de
  nova versão com botão Atualizar e aviso de primeiro uso explicando
  instalar e abrir pelo ícone da tela inicial
- ✅ **Backup completo `.grana`** (JSON versionado): todos os perfis ou só
  o perfil atual — perfis, contas, categorias, lançamentos, regras
  aprendidas, histórico de importações, recorrências, metas/aportes e
  preferências; restauração com prévia (data e contagens) e dois modos,
  **substituir tudo** (preserva IDs e impressões digitais: reimportar
  extrato depois não duplica) ou **importar como perfil novo** (IDs
  remapeados, sem tocar nos existentes). O backup não é criptografado:
  guarde em lugar seguro
- ✅ **Privacidade e LGPD** em Mais: aviso completo datado e expansível,
  baixar meus dados (= backup), apagar todos os dados do aparelho com
  confirmação forte (digitar APAGAR) e guia rápido "Como começar" com
  passos de instalação. Sem analytics, anúncios, rastreamento, cookies
  próprios, login ou backend; extrato é lido só no aparelho e dados só
  saem por exportação que o usuário faz

## Próximos passos (só com aprovação)

Login e sincronização entre aparelhos são apenas desenho futuro (Etapa 7
do planejamento) e não estão implementados. Nenhuma etapa nova começa sem
aprovação explícita.

## Rodar localmente

```bash
npm install
npm run dev      # desenvolvimento
npm test         # testes (Vitest)
npm run build    # build de produção (base /Grana-Clara/, gera ícones + sw.js)
npm run icons    # opcional: grava os ícones em public/icons/ (dev)
```

## Publicação

GitHub Pages em https://nasc007.github.io/Grana-Clara/ — todo push na `main`
republica o app automaticamente pelo workflow já criado no repositório
(cópia de referência em [`deploy-pages.yml.txt`](deploy-pages.yml.txt)).

## Privacidade

Dados locais no aparelho (IndexedDB), sem login, sem anúncios e sem
rastreamento. Detalhes em [PRIVACIDADE.md](PRIVACIDADE.md).

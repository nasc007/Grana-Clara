# Grana Clara 💚

Controle financeiro pessoal para celular: quanto entrou, quanto saiu e para
onde o dinheiro foi — com os dados guardados **no próprio aparelho**.

PWA mobile-first, sem login e sem servidor na v1, seguindo o mesmo padrão do
[Preço Certo](https://github.com/nasc007/Preco-Certo).

## Estado atual — Etapa 4 (importação de extrato com deduplicação)

- ✅ Perfil local sem login/senha: criar, trocar e editar; vários perfis no
  mesmo aparelho, cada um com dados separados
- ✅ Contas por perfil: corrente, poupança, cartão de crédito (fechamento,
  vencimento e limite), dinheiro e investimento — criar, editar e arquivar,
  com saldo inicial (pode ser negativo pelo botão ±, ex.: cheque especial/
fatura), cor e ícone; saldo atual calculado dos lançamentos pagos
- ✅ Lançamento rápido no botão **+**: receita, despesa e transferência entre
  contas, com valor, data, conta, categoria, descrição, tags, observação e
  situação pago/pendente (pendente fica fora do saldo até ser confirmado)
- ✅ Editar e excluir lançamento (com confirmação); categorias prontas +
  criar/editar/arquivar categoria
- ✅ Lista do mês financeiro (respeita o dia de início do perfil), agrupada
  por dia, com busca e filtros por tipo, conta e categoria e totais de
  entradas/saídas/resultado do período visível
- ✅ Dashboard na Início: saldo total, entradas/saídas/resultado do mês
  financeiro com navegação ‹ ›, comparação com o mês anterior, gasto por
  categoria em barras com % e valor, evolução acumulada do mês em gráfico,
  pendentes a vencer, contas com saldo e lançamentos recentes
- ✅ Aba Relatórios: período mês/trimestre/ano/personalizado, despesas e
  receitas por categoria, movimento por conta (transferência separada),
  entradas × saídas dos últimos 6 meses, maiores despesas e média diária;
  exportação em PDF (imprimir/salvar, tema claro) e planilha CSV para Excel,
  gerados no aparelho
- ✅ Tema Claro / Escuro / Automático e paleta arrojada azul-noite `#0B1020`,
  verde-lima `#A3E635`, violeta `#8B5CF6`
- ✅ Importação de extrato da Ailos/Viacredi em CSV (principal) e PDF
  (alternativo, texto extraído no aparelho, sinal pela variação do saldo) e
  do Nubank em OFX (parser OFX genérico, SGML ou XML, com detecção
  automática do formato), com prévia em três grupos — novos, já importados
  ignorados e duvidosos (manual equivalente, com opção de mesclar sem
  duplicar); no OFX a deduplicação usa o FITID estável do banco, então
  reimportar o mesmo arquivo ou um período maior sobreposto nunca duplica
- ✅ Deduplicação por impressão digital + contagem de ocorrências: importar
  o extrato do mês inteiro toda semana nunca duplica valores; transações
  idênticas legítimas entram uma vez cada; edições do usuário em lançamento
  importado nunca são sobrescritas
- ✅ Categorização automática por regras genéricas e regras aprendidas
  (trecho da descrição → categoria); Pix genérico sem contraparte cai na
  fila "a revisar" para categorizar, com aprendizado opcional
- ✅ Conferência de saldo pós-importação contra o saldo final do extrato
  (divergência é avisada, nunca corrigida em silêncio) e histórico de
  importações com desfazer (remove só o que aquela importação criou)

## Próximos passos (só com aprovação)

| Etapa | Entrega |
|---|---|
| 5 | Parcelas, recorrências e metas |
| 6 | PWA instalável, offline, backup/restauração e LGPD |

## Rodar localmente

```bash
npm install
npm run dev      # desenvolvimento
npm test         # testes (Vitest)
npm run build    # build de produção (base /Grana-Clara/)
```

## Publicação

GitHub Pages em https://nasc007.github.io/Grana-Clara/ — todo push na `main`
republica o app automaticamente pelo workflow já criado no repositório
(cópia de referência em [`deploy-pages.yml.txt`](deploy-pages.yml.txt)).

## Privacidade

Dados locais no aparelho (IndexedDB), sem login, sem anúncios e sem
rastreamento. Detalhes em [PRIVACIDADE.md](PRIVACIDADE.md).

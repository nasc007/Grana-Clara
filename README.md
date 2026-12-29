# Grana Clara 💚

Controle financeiro pessoal para celular: quanto entrou, quanto saiu e para
onde o dinheiro foi — com os dados guardados **no próprio aparelho**.

PWA mobile-first, sem login e sem servidor na v1, seguindo o mesmo padrão do
[Preço Certo](https://github.com/nasc007/Preco-Certo).

## Estado atual — Etapa 2 (contas e lançamentos)

- ✅ Perfil local sem login/senha: criar, trocar e editar; vários perfis no
  mesmo aparelho, cada um com dados separados
- ✅ Contas por perfil: corrente, poupança, cartão de crédito (fechamento,
  vencimento e limite), dinheiro e investimento — criar, editar e arquivar,
  com saldo inicial, cor e ícone; saldo atual calculado dos lançamentos pagos
- ✅ Lançamento rápido no botão **+**: receita, despesa e transferência entre
  contas, com valor, data, conta, categoria, descrição, tags, observação e
  situação pago/pendente (pendente fica fora do saldo até ser confirmado)
- ✅ Editar e excluir lançamento (com confirmação); categorias prontas +
  criar/editar/arquivar categoria
- ✅ Lista do mês financeiro (respeita o dia de início do perfil), agrupada
  por dia, com busca e filtros por tipo, conta e categoria e totais de
  entradas/saídas/resultado do período visível
- ✅ Início com saldo total das contas e resumo do mês atual, com dados reais
  do perfil — sem gráficos ainda (Etapa 3) e sem dados de exemplo
- ✅ Tema Claro / Escuro / Automático e paleta arrojada azul-noite `#0B1020`,
  verde-lima `#A3E635`, violeta `#8B5CF6`
- 🚧 Importar continua tela "em construção" honesta (Etapa 4); a estrutura do
  lançamento já guarda origem e campos de impressão digital/documento para a
  deduplicação futura

## Próximos passos (só com aprovação)

| Etapa | Entrega |
|---|---|
| 3 | Dashboard do mês e relatórios |
| 4 | Importação de extrato (Ailos CSV/PDF, Nubank) com deduplicação — importar o mesmo extrato várias vezes nunca duplica valores |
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

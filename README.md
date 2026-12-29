# Grana Clara 💚

Controle financeiro pessoal para celular: quanto entrou, quanto saiu e para
onde o dinheiro foi — com os dados guardados **no próprio aparelho**.

PWA mobile-first, sem login e sem servidor na v1, seguindo o mesmo padrão do
[Preço Certo](https://github.com/nasc007/Preco-Certo).

## Estado atual — Etapa 1 (base e perfil)

- ✅ Perfil local sem login/senha: criar, trocar e editar; vários perfis no
  mesmo aparelho, cada um com dados separados
- ✅ Avatar por iniciais e cor, moeda Real (R$), dia de início do mês financeiro
- ✅ Categorias prontas cadastradas na criação do perfil
- ✅ Tema Claro / Escuro / Automático (padrão automático, sem piscar tela clara)
- ✅ Paleta arrojada: azul-noite `#0B1020`, verde-lima `#A3E635`, violeta `#8B5CF6`
- ✅ Navegação principal: Início, Lançamentos, Importar, Mais
- 🚧 Lançamentos e Importar são telas "em construção" honestas — sem dados de
  exemplo apresentados como reais

## Próximos passos (só com aprovação)

| Etapa | Entrega |
|---|---|
| 2 | Contas e lançamentos (receita, despesa, transferência, busca) |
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

GitHub Pages em https://nasc007.github.io/Grana-Clara/ — o workflow está em
[`deploy-pages.yml.txt`](deploy-pages.yml.txt) e precisa ser criado uma única
vez em `.github/workflows/deploy-pages.yml`, com **Settings → Pages → Source:
GitHub Actions**. Depois disso, todo push na `main` republica o app.

## Privacidade

Dados locais no aparelho (IndexedDB), sem login, sem anúncios e sem
rastreamento. Detalhes em [PRIVACIDADE.md](PRIVACIDADE.md).

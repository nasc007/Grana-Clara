# Arquitetura — Grana Clara

Mesma base do Preço Certo: **React 19 + TypeScript + Vite + Tailwind CSS 4 +
Dexie (IndexedDB)**, interface mobile-first em português.

## Camadas

- `src/domain/` — tipos e regras puras (perfil, categoria, dinheiro em
  **centavos**, categorias prontas). Sem dependência de banco ou tela.
- `src/infrastructure/` — Dexie/IndexedDB (`db.ts`), migrações versionadas.
- `src/application/` — casos de uso (criar/trocar/editar perfil, seed de
  categorias, perfil ativo).
- `src/App.tsx` — shell, perfil e navegação.
- `src/finance-ui.tsx` — telas da Etapa 2 (contas, categorias, lançamento
  rápido, lista do mês e resumo da Início).
- `src/theme.ts` — tema Claro/Escuro/Automático; o `index.html` aplica o tema
  salvo antes da primeira pintura, sem flash.

## Dados

- Tabelas v1: `profiles`, `categories`; v2 (Etapa 2): `accounts`,
  `transactions` — sempre com `profileId`, dados de um perfil nunca vazam
  para outro. Regras de categorização e importações entram na Etapa 4.
- Lançamento guarda `origin` (manual/importado/…) e campos opcionais de
  impressão digital, documento e descrição original, preparando a
  deduplicação da importação sem implementar a Etapa 4 antes da hora.
- Saldo = saldo inicial + lançamentos **pagos** a partir da data do saldo
  inicial; pendente não entra. Transferência move entre contas e fica fora
  dos totais de entradas/saídas.
- Preferências simples (perfil ativo, tema) em `localStorage` com prefixo
  `grana-clara:`.
- Dinheiro sempre em centavos (inteiro); formatação em Real só na exibição.

## Testes

Vitest + fake-indexeddb, com dados fictícios. Extrato real nunca entra no
código, nos testes ou no repositório.

## Publicação

Build com base `/Grana-Clara/` para o GitHub Pages. Workflow já criado no repositório; cópia de referência em
`deploy-pages.yml.txt`.

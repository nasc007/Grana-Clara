# Arquitetura — Grana Clara

Mesma base do Preço Certo: **React 19 + TypeScript + Vite + Tailwind CSS 4 +
Dexie (IndexedDB)**, interface mobile-first em português.

## Camadas

- `src/domain/` — tipos e regras puras (perfil, categoria, dinheiro em
  **centavos**, categorias prontas). Sem dependência de banco ou tela.
- `src/infrastructure/` — Dexie/IndexedDB (`db.ts`), migrações versionadas.
- `src/application/` — casos de uso (criar/trocar/editar perfil, seed de
  categorias, perfil ativo).
- `src/App.tsx` — shell e telas da Etapa 1.
- `src/theme.ts` — tema Claro/Escuro/Automático; o `index.html` aplica o tema
  salvo antes da primeira pintura, sem flash.

## Dados

- Tabelas v1: `profiles`, `categories` (sempre com `profileId` — dados de um
  perfil nunca vazam para outro).
- Contas, lançamentos, regras de categorização e importações entram nas
  Etapas 2–4 com novas versões do banco.
- Preferências simples (perfil ativo, tema) em `localStorage` com prefixo
  `grana-clara:`.
- Dinheiro sempre em centavos (inteiro); formatação em Real só na exibição.

## Testes

Vitest + fake-indexeddb, com dados fictícios. Extrato real nunca entra no
código, nos testes ou no repositório.

## Publicação

Build com base `/Grana-Clara/` para o GitHub Pages. Workflow em
`deploy-pages.yml.txt` (criação manual única em `.github/workflows/`).

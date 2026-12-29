# Arquitetura — Grana Clara

Mesma base do Preço Certo: **React 19 + TypeScript + Vite + Tailwind CSS 4 +
Dexie (IndexedDB)**, interface mobile-first em português. **v1 completa
(Etapas 1–6)**; login/sincronização (Etapa 7) é só desenho futuro.

## Camadas

- `src/domain/` — tipos e regras puras: perfil/categoria, finanças
  (contas, lançamentos, dinheiro em **centavos**), importação
  (parsers Ailos CSV/PDF, Nubank OFX, fatura de cartão, deduplicação),
  relatórios, planejamento (parcelas/recorrências/metas) e backup
  (formato `.grana`, validação e remapeamento de IDs). Sem dependência de
  banco ou tela.
- `src/infrastructure/` — Dexie/IndexedDB (`db.ts`), migrações versionadas.
- `src/application/` — casos de uso: perfis, finanças, importações,
  planejamento e backup/restauração/apagar dados.
- `src/App.tsx` — shell, perfil e navegação (Início, Lançamentos,
  Relatórios, Importar, Mais).
- `src/finance-ui.tsx`, `src/reports-ui.tsx`, `src/import-ui.tsx`,
  `src/planning-ui.tsx` — telas das Etapas 2–5.
- `src/settings-ui.tsx` — Etapa 6: backup/restauração, privacidade e
  LGPD, guia "Como começar" e aviso de instalação de primeiro uso.
- `src/pwa/` — service worker (template gerado no build), registro com
  aviso de atualização, convite de instalação e decisão do aviso de
  primeiro uso.
- `src/theme.ts` — tema Claro/Escuro/Automático; o `index.html` aplica o
  tema salvo antes da primeira pintura, sem flash.
- `scripts/icon-render.mjs` — desenho/renderização dos ícones PNG do PWA
  a partir do favicon, sem dependências.

## Dados

- Tabelas: v1 `profiles`, `categories`; v2 (Etapa 2) `accounts`,
  `transactions`; v3 (Etapa 4) `imports`, `categoryRules`; v4 (Etapa 5)
  `recurrences`, `goals`, `goalContributions` — sempre com `profileId`,
  dados de um perfil nunca vazam para outro.
- Lançamento guarda `origin` (manual/importado/recorrente/parcela),
  impressão digital de deduplicação, documento e descrição original do
  banco. Reimportar extrato nunca duplica nem sobrescreve edição do
  usuário.
- Saldo = saldo inicial + lançamentos **pagos** a partir da data do saldo
  inicial; pendente não entra. Transferência e pagamento de fatura movem
  dinheiro sem virar receita/despesa.
- Preferências simples (perfil ativo, tema, última conta, aviso de
  instalação) em `localStorage` com prefixo `grana-clara:`.
- Dinheiro sempre em centavos (inteiro); formatação em Real só na exibição.
- Sem analytics, anúncios, rastreamento, cookies próprios, login ou
  backend. Arquivo de extrato é lido só no aparelho.

## Backup (`.grana`)

JSON versionado com todos os perfis (padrão) ou um perfil: tabelas
inteiras + preferências simples. Restaurar **substituindo tudo** preserva
IDs e impressões digitais (deduplicação continua valendo);
**importar como perfil novo** remapeia todos os IDs e ajusta a impressão
digital para a nova conta. O arquivo não é criptografado na v1.

## PWA e offline

Manifest em `public/manifest.webmanifest` (nome Grana Clara, cores
azul-noite `#0B1020`, ícones 192/512/maskable). Ícones e `sw.js` são
**gerados no build** pelo plugin em `vite.config.ts` — sem binário
versionado e sem passo manual no workflow. O service worker faz precache
só do app shell (HTML/JS/CSS/ícones/manifest), com cache versionado pelo
conteúdo do build; navegação é rede-primeiro com fallback offline e a
nova versão só assume quando o usuário toca em **Atualizar**. Dados
financeiros ficam no IndexedDB e nunca entram no cache.

## Testes

Vitest + fake-indexeddb, com dados fictícios — incluindo
backup→apagar→restaurar com deduplicação pós-restauração, arquivo
inválido/versão futura, separação por perfil, service worker e manifest.
Extrato real nunca entra no código, nos testes ou no repositório.

## Publicação

Build com base `/Grana-Clara/` para o GitHub Pages em
https://nasc007.github.io/Grana-Clara/. Workflow já criado no
repositório; cópia de referência em `deploy-pages.yml.txt`. Todo push na
`main` republica automaticamente.

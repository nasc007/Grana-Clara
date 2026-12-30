import {
  accountBalanceCents,
  type Transaction,
} from '../domain/finance'
import {
  classifyLines,
  extractPdfCells,
  findDuplicateGroups,
  looksLikeAilosCardFatura,
  looksLikeOfx,
  normalizeDescription,
  parseAilosCardPdfCells,
  parseAilosCsv,
  parseOfx,
  parseAilosPdfText,
  pdfCellsToRows,
  rulePatternFromDescription,
  statementSignCheck,
  suggestCategoryId,
  type ClassifiedLine,
  type ParsedStatement,
} from '../domain/import'
import type { CategoryRule, ImportRecord } from '../domain/import-record'
import { db } from '../infrastructure/db'
import { listAccounts, listTransactions } from './finance'
import { listCategories } from './profiles'

function newId(): string {
  return crypto.randomUUID()
}

function nowISO(): string {
  return new Date().toISOString()
}

/** Lê o arquivo escolhido no aparelho e interpreta o extrato. */
export async function parseStatementFile(file: File): Promise<ParsedStatement> {
  const buffer = await file.arrayBuffer()
  const head = new TextDecoder('iso-8859-1').decode(buffer.slice(0, 5))
  if (head.startsWith('%PDF') || file.name.toLowerCase().endsWith('.pdf')) {
    const cells = await extractPdfCells(buffer)
    if (!cells) {
      throw new Error(
        'Não consegui ler o texto deste PDF no aparelho. Para a conta corrente, importe o extrato em CSV da Ailos, que é mais confiável; para o cartão Ailos, confira se é o PDF da fatura gerado pelo app.',
      )
    }
    // Fatura do cartão Ailos × extrato da conta corrente: pelo conteúdo.
    if (looksLikeAilosCardFatura(cells)) {
      return parseAilosCardPdfCells(cells)
    }
    return parseAilosPdfText(pdfCellsToRows(cells))
  }
  // OFX de alguns bancos declara charset 1252/latin1 no cabeçalho.
  const header = new TextDecoder('iso-8859-1').decode(buffer.slice(0, 512))
  const declaredLatin = /CHARSET\s*:\s*(1252|ISO-8859)/i.test(header)
  let text = new TextDecoder(declaredLatin ? 'windows-1252' : 'utf-8').decode(
    buffer,
  )
  if (text.includes('�')) {
    text = new TextDecoder('windows-1252').decode(buffer)
  }
  if (looksLikeOfx(text) || file.name.toLowerCase().endsWith('.ofx')) {
    return parseOfx(text)
  }
  if (!/data do extrato/i.test(text) && !/;titulo;/i.test(text)) {
    throw new Error(
      'Não reconheci este arquivo. Formatos aceitos: extrato OFX (ex.: Nubank), CSV ou PDF da conta Ailos/Viacredi e PDF da fatura do cartão Ailos.',
    )
  }
  return parseAilosCsv(text)
}

export interface PreviewLine extends ClassifiedLine {
  /** Categoria sugerida (regras) ou escolhida na prévia. */
  categoryId?: string
  /** Novo: entra se marcado. Duvidoso: 'merge' | 'import' | 'skip'. */
  selected: boolean
  doubtfulAction: 'merge' | 'import' | 'skip'
}

export interface ImportPreview {
  statement: ParsedStatement
  accountId: string
  lines: PreviewLine[]
  newCount: number
  duplicateCount: number
  doubtfulCount: number
  /**
   * Trava de sinais: o saldo do arquivo só fecha invertendo entradas e
   * saídas. A prévia bloqueia a confirmação até inverter e conferir.
   */
  signsInverted: boolean
}

export async function buildPreview(
  profileId: string,
  accountId: string,
  statement: ParsedStatement,
): Promise<ImportPreview> {
  const account = await db.accounts.get(accountId)
  if (!account || account.profileId !== profileId) {
    throw new Error('Escolha uma conta deste perfil para importar.')
  }
  if (statement.accountKind === 'credit_card' && account.type !== 'credit_card') {
    throw new Error(
      'Este arquivo é a fatura de um cartão de crédito. Escolha uma conta do tipo "Cartão de crédito" como destino (crie uma em Mais, se ainda não tiver).',
    )
  }
  const [existing, categories, rules] = await Promise.all([
    listTransactions(profileId),
    listCategories(profileId),
    listCategoryRules(profileId),
  ])
  const classified = classifyLines(accountId, statement.lines, existing, {
    // Fatura fechada importada depois: compra manual do mês pode estar com
    // data distante da do arquivo; vira duvidoso para mesclar, sem duplicar.
    manualMatchWindowDays: account.type === 'credit_card' ? 45 : 3,
  })
  const lines: PreviewLine[] = classified.map((item) => ({
    ...item,
    categoryId: suggestCategoryId(item.line, rules, categories),
    selected: item.classification === 'new',
    doubtfulAction: 'merge',
  }))
  return {
    statement,
    accountId,
    lines,
    newCount: lines.filter((l) => l.classification === 'new').length,
    duplicateCount: lines.filter((l) => l.classification === 'duplicate').length,
    doubtfulCount: lines.filter((l) => l.classification === 'doubtful').length,
    signsInverted: statementSignCheck(statement) === 'inverted',
  }
}

/**
 * Inverte entradas/saídas da prévia e reconfere tudo (deduplicação e
 * categorias) — saída da trava de sinais quando o saldo do arquivo prova
 * que os sinais vieram trocados.
 */
export async function flipPreviewSigns(
  profileId: string,
  preview: ImportPreview,
): Promise<ImportPreview> {
  const flipped: ParsedStatement = {
    ...preview.statement,
    lines: preview.statement.lines.map((line) => ({
      ...line,
      type: line.type === 'income' ? 'expense' : 'income',
      cardPayment: undefined,
    })),
  }
  return buildPreview(profileId, preview.accountId, flipped)
}

export interface ImportResult {
  record: ImportRecord
  createdCount: number
  mergedCount: number
  reviewCount: number
}

/**
 * Confirma a importação: entram só os novos marcados; duvidosos conforme a
 * decisão (mesclar com o manual, importar separado ou ignorar). Duplicados
 * nunca entram e edições anteriores nunca são tocadas.
 */
export async function confirmImport(
  profileId: string,
  fileName: string,
  preview: ImportPreview,
): Promise<ImportResult> {
  const account = await db.accounts.get(preview.accountId)
  if (!account || account.profileId !== profileId) {
    throw new Error('Conta de destino não encontrada neste perfil.')
  }
  if (preview.signsInverted) {
    throw new Error(
      'Os sinais deste extrato parecem trocados (o saldo só fecha invertendo entradas e saídas). Inverta os sinais na prévia e confira antes de importar.',
    )
  }
  const importId = newId()
  const now = nowISO()
  let createdCount = 0
  let mergedCount = 0
  let reviewCount = 0

  await db.transaction(
    'rw',
    db.transactions,
    db.imports,
    async () => {
      for (const item of preview.lines) {
        const { line } = item
        if (item.classification === 'duplicate') continue
        if (item.classification === 'doubtful') {
          if (item.doubtfulAction === 'skip') continue
          if (item.doubtfulAction === 'merge' && item.existingMatchId) {
            const existingTx = await db.transactions.get(item.existingMatchId)
            if (existingTx && existingTx.profileId === profileId) {
              // Mesmo lançamento de outro formato (ou com sinal trocado de
              // importação antiga): mantém o existente, corrige tipo/sinal
              // e identidade, preservando categoria/edições do usuário.
              const editedDescription =
                existingTx.description !==
                (existingTx.originalDescription ?? existingTx.description)
              await db.transactions.put({
                ...existingTx,
                type: line.type,
                amountCents: line.amountCents,
                date: line.date,
                origin: 'imported',
                status: 'paid',
                description: editedDescription
                  ? existingTx.description
                  : line.description,
                needsReview:
                  existingTx.categoryId || line.cardPayment
                    ? undefined
                    : existingTx.needsReview,
                cardPayment: line.cardPayment || undefined,
                fingerprint: item.fingerprint,
                documentId: line.documentId,
                originalDescription: line.description,
                statementDate: line.statementDate,
                updatedAt: now,
              })
              mergedCount++
              continue
            }
          }
          if (item.doubtfulAction === 'merge' && item.manualMatchId) {
            const manual = await db.transactions.get(item.manualMatchId)
            if (manual && manual.profileId === profileId) {
              // Mescla: o manual ganha a identidade do banco, sem duplicar
              // valor e sem perder descrição/categoria do usuário.
              await db.transactions.put({
                ...manual,
                // Transferência manual de pagamento de fatura mantém o tipo;
                // só ganha a identidade do banco para não duplicar.
                origin: manual.type === 'transfer' ? manual.origin : 'imported',
                // O banco confirmou: previsto (parcela/recorrência) vira
                // pago na mescla, sem duplicar o valor.
                status: 'paid',
                needsReview: manual.categoryId ? undefined : manual.needsReview,
                fingerprint: item.fingerprint,
                documentId: line.documentId,
                originalDescription: line.description,
                statementDate: line.statementDate,
                updatedAt: now,
              })
              mergedCount++
              continue
            }
          }
          // 'import': cai para criação normal abaixo.
        } else if (!item.selected) {
          continue
        }
        const needsReview = !item.categoryId && !line.cardPayment
        if (needsReview) reviewCount++
        const transaction: Transaction = {
          id: newId(),
          profileId,
          type: line.type,
          amountCents: line.amountCents,
          date: line.date,
          accountId: preview.accountId,
          categoryId: line.cardPayment ? undefined : item.categoryId,
          description: line.description,
          tags: [],
          status: 'paid',
          origin: 'imported',
          fingerprint: item.fingerprint,
          documentId: line.documentId,
          originalDescription: line.description,
          statementDate: line.statementDate,
          importId,
          needsReview: needsReview || undefined,
          cardPayment: line.cardPayment || undefined,
          createdAt: now,
          updatedAt: now,
        }
        await db.transactions.add(transaction)
        createdCount++
      }
    },
  )

  // Conferência de saldo: saldo calculado da conta vs. saldo final do extrato.
  const transactions = await listTransactions(profileId)
  const calculated = accountBalanceCents(account, transactions)
  const statementFinal = preview.statement.finalBalanceCents
  let balanceCheck: ImportRecord['balanceCheck'] = 'unknown'
  let balanceDiffCents: number | undefined
  if (statementFinal !== undefined) {
    balanceDiffCents = calculated - statementFinal
    balanceCheck = balanceDiffCents === 0 ? 'ok' : 'divergent'
  }

  const record: ImportRecord = {
    id: importId,
    profileId,
    accountId: preview.accountId,
    fileName,
    format: preview.statement.format,
    bankLabel: preview.statement.bankLabel,
    periodStart: preview.statement.periodStart,
    periodEnd: preview.statement.periodEnd,
    importedAt: now,
    createdCount,
    duplicateCount: preview.duplicateCount,
    mergedCount,
    statementFinalBalanceCents: statementFinal,
    balanceCheck,
    balanceDiffCents,
  }
  await db.imports.add(record)
  return { record, createdCount, mergedCount, reviewCount }
}

export async function listImports(profileId: string): Promise<ImportRecord[]> {
  const records = await db.imports.where('profileId').equals(profileId).toArray()
  return records.sort((a, b) => b.importedAt.localeCompare(a.importedAt))
}

/**
 * Desfaz uma importação: remove exatamente os lançamentos que ela criou.
 * Mesclados (manuais que ganharam identidade do banco) não são apagados.
 * Retorna quantos foram removidos e quantos tinham sido editados depois.
 */
export async function undoImport(
  profileId: string,
  importId: string,
): Promise<{ removed: number; editedRemoved: number }> {
  const record = await db.imports.get(importId)
  if (!record || record.profileId !== profileId) {
    throw new Error('Importação não encontrada neste perfil.')
  }
  if (record.undoneAt) throw new Error('Esta importação já foi desfeita.')
  const created = await db.transactions
    .where('importId')
    .equals(importId)
    .toArray()
  const mine = created.filter((tx) => tx.profileId === profileId)
  const editedRemoved = mine.filter(
    (tx) => tx.updatedAt !== tx.createdAt,
  ).length
  await db.transaction('rw', db.transactions, db.imports, async () => {
    await db.transactions.bulkDelete(mine.map((tx) => tx.id))
    await db.imports.put({ ...record, undoneAt: nowISO() })
  })
  return { removed: mine.length, editedRemoved }
}


// ------------------------------------------------- limpeza de duplicados

export interface DuplicateCleanupGroup {
  key: string
  date: string
  amountCents: number
  description: string
  keeper: Transaction
  candidates: Array<{
    transaction: Transaction
    /** Manual: nunca pré-marcado; só sai com confirmação item a item. */
    manual: boolean
    /** Efeito no saldo da conta se este candidato for removido. */
    balanceEffectCents: number
  }>
}

export interface DuplicateCleanupPreview {
  accountId: string
  groups: DuplicateCleanupGroup[]
  balanceBeforeCents: number
}

/** Efeito no saldo calculado da conta ao remover um lançamento. */
function removalBalanceEffect(
  account: { id: string; initialBalanceDate: string },
  tx: Transaction,
): number {
  if (tx.status !== 'paid' || tx.date < account.initialBalanceDate) return 0
  if (tx.type === 'income') return -tx.amountCents
  if (tx.type === 'expense') return tx.amountCents
  return 0
}

/**
 * Prévia da limpeza de duplicados de uma conta: grupos prováveis (mesma
 * data/valor/descrição, vindos de importações em formatos diferentes),
 * quem fica, candidatos à remoção e saldo atual. Nada é removido aqui.
 */
export async function previewDuplicateCleanup(
  profileId: string,
  accountId: string,
): Promise<DuplicateCleanupPreview> {
  const account = await db.accounts.get(accountId)
  if (!account || account.profileId !== profileId) {
    throw new Error('Escolha uma conta deste perfil para limpar duplicados.')
  }
  const transactions = await listTransactions(profileId)
  const groups = findDuplicateGroups(accountId, transactions).map((group) => ({
    key: group.key,
    date: group.date,
    amountCents: group.amountCents,
    description: group.description,
    keeper: group.keeper,
    candidates: group.candidates.map((tx) => ({
      transaction: tx,
      manual: tx.origin === 'manual',
      balanceEffectCents: removalBalanceEffect(account, tx),
    })),
  }))
  return {
    accountId,
    groups,
    balanceBeforeCents: accountBalanceCents(account, transactions),
  }
}

/**
 * Remove os duplicados confirmados na prévia. Só aceita IDs que sejam
 * candidatos detectados nesta conta (nunca o lançamento que fica, nunca
 * lançamento de outro perfil/conta). Categoria/observação/tags de uma
 * cópia removida são aproveitadas no lançamento que fica, se ele ainda
 * não tiver — assim manter a cópia certa não perde a categorização.
 */
export async function cleanDuplicates(
  profileId: string,
  accountId: string,
  removeIds: string[],
): Promise<{ removed: number; balanceBeforeCents: number; balanceAfterCents: number }> {
  const account = await db.accounts.get(accountId)
  if (!account || account.profileId !== profileId) {
    throw new Error('Conta não encontrada neste perfil.')
  }
  const preview = await previewDuplicateCleanup(profileId, accountId)
  const candidateToKeeper = new Map<string, Transaction>()
  for (const group of preview.groups) {
    for (const candidate of group.candidates) {
      candidateToKeeper.set(candidate.transaction.id, group.keeper)
    }
  }
  const uniqueIds = [...new Set(removeIds)]
  for (const id of uniqueIds) {
    if (!candidateToKeeper.has(id)) {
      throw new Error(
        'Um dos lançamentos marcados não é duplicado detectado nesta conta. Refaça a verificação antes de remover.',
      )
    }
  }
  const now = nowISO()
  await db.transaction('rw', db.transactions, async () => {
    for (const id of uniqueIds) {
      const removed = await db.transactions.get(id)
      const keeperRef = candidateToKeeper.get(id)!
      const keeper = await db.transactions.get(keeperRef.id)
      if (removed && keeper && keeper.profileId === profileId) {
        const merged: Transaction = {
          ...keeper,
          categoryId: keeper.categoryId ?? removed.categoryId,
          observation: keeper.observation ?? removed.observation,
          tags: keeper.tags.length > 0 ? keeper.tags : removed.tags,
          needsReview:
            keeper.categoryId || removed.categoryId
              ? undefined
              : keeper.needsReview,
          updatedAt:
            keeper.categoryId || !removed.categoryId ? keeper.updatedAt : now,
        }
        if (merged !== keeper) await db.transactions.put(merged)
      }
    }
    await db.transactions.bulkDelete(uniqueIds)
  })
  const transactions = await listTransactions(profileId)
  return {
    removed: uniqueIds.length,
    balanceBeforeCents: preview.balanceBeforeCents,
    balanceAfterCents: accountBalanceCents(account, transactions),
  }
}

// ------------------------------------------------- fila a revisar e regras

/**
 * Fila "a revisar" do perfil. Com `accountId`, traz só os itens daquela
 * conta/banco — é assim que a tela de importação usa, filtrando pela conta
 * selecionada. Sem `accountId`, traz a fila inteira do perfil.
 */
export async function listReviewQueue(
  profileId: string,
  accountId?: string,
): Promise<Transaction[]> {
  const transactions = await listTransactions(profileId)
  return transactions.filter(
    (tx) => tx.needsReview && (!accountId || tx.accountId === accountId),
  )
}

export async function listCategoryRules(
  profileId: string,
): Promise<CategoryRule[]> {
  return db.categoryRules.where('profileId').equals(profileId).toArray()
}

export async function saveCategoryRule(
  profileId: string,
  pattern: string,
  categoryId: string,
  kind: 'income' | 'expense',
): Promise<CategoryRule> {
  const normalized = normalizeDescription(pattern)
  if (!normalized) throw new Error('Informe um trecho da descrição para a regra.')
  const category = await db.categories.get(categoryId)
  if (!category || category.profileId !== profileId) {
    throw new Error('Categoria não encontrada neste perfil.')
  }
  const existing = await listCategoryRules(profileId)
  const found = existing.find(
    (rule) => rule.pattern === normalized && rule.kind === kind,
  )
  if (found) {
    const updated = { ...found, categoryId }
    await db.categoryRules.put(updated)
    return updated
  }
  const rule: CategoryRule = {
    id: newId(),
    profileId,
    pattern: normalized,
    categoryId,
    kind,
    createdAt: nowISO(),
  }
  await db.categoryRules.add(rule)
  return rule
}

export async function deleteCategoryRule(
  profileId: string,
  ruleId: string,
): Promise<void> {
  const rule = await db.categoryRules.get(ruleId)
  if (!rule || rule.profileId !== profileId) {
    throw new Error('Regra não encontrada neste perfil.')
  }
  await db.categoryRules.delete(ruleId)
}

/**
 * Categoriza um lançamento da fila "a revisar". Se `learnRule`, salva regra
 * a partir da descrição original e aplica a mesma categoria aos outros
 * itens da fila com descrição equivalente — só dentro da mesma conta, para
 * a categorização em lote respeitar o filtro da tela de importação. A regra
 * aprendida em si continua valendo para importações futuras de qualquer
 * conta.
 */
export async function categorizeReviewItem(
  profileId: string,
  transactionId: string,
  categoryId: string,
  learnRule: boolean,
): Promise<{ appliedTo: number; rulePattern?: string }> {
  const tx = await db.transactions.get(transactionId)
  if (!tx || tx.profileId !== profileId) {
    throw new Error('Lançamento não encontrado neste perfil.')
  }
  if (tx.type === 'transfer') throw new Error('Transferência não tem categoria.')
  const category = await db.categories.get(categoryId)
  if (!category || category.profileId !== profileId) {
    throw new Error('Categoria não encontrada neste perfil.')
  }
  const now = nowISO()
  await db.transactions.put({
    ...tx,
    categoryId,
    needsReview: undefined,
    updatedAt: now,
  })
  let appliedTo = 1
  let rulePattern: string | undefined
  if (learnRule) {
    rulePattern = rulePatternFromDescription(
      tx.originalDescription ?? tx.description,
    )
    if (rulePattern) {
      await saveCategoryRule(profileId, rulePattern, categoryId, tx.type)
      const queue = await listReviewQueue(profileId, tx.accountId)
      for (const item of queue) {
        if (
          item.type === tx.type &&
          normalizeDescription(item.originalDescription ?? item.description)
            .includes(rulePattern)
        ) {
          await db.transactions.put({
            ...item,
            categoryId,
            needsReview: undefined,
            updatedAt: now,
          })
          appliedTo++
        }
      }
    }
  }
  return { appliedTo, rulePattern }
}

export { listAccounts }

/**
 * Domínio financeiro da Etapa 2: contas e lançamentos.
 *
 * Regras centrais:
 * - dinheiro sempre em centavos (inteiro), valor do lançamento sempre positivo;
 * - o sinal vem do tipo (receita entra, despesa sai, transferência move);
 * - só lançamento **pago** mexe no saldo e nos totais realizados;
 *   pendente fica visível na lista, mas fora do saldo;
 * - transferência nunca é receita nem despesa: não altera o total do perfil
 *   nem entra nos totais de entradas/saídas.
 */

export type AccountType =
  | 'checking'
  | 'savings'
  | 'credit_card'
  | 'cash'
  | 'investment'
  | 'other'

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  checking: 'Conta corrente',
  savings: 'Poupança',
  credit_card: 'Cartão de crédito',
  cash: 'Dinheiro',
  investment: 'Investimento',
  other: 'Outra',
}

/**
 * Nome da conta com o tipo, para seletores e referências soltas.
 * Conta e cartão do mesmo banco podem ter o mesmo nome ("Ailos" corrente
 * e "Ailos" cartão); o tipo entre parênteses evita confundir os dois.
 */
export function accountDisplayName(account: {
  name: string
  type: AccountType
}): string {
  return `${account.name} (${ACCOUNT_TYPE_LABELS[account.type]})`
}

export interface Account {
  id: string
  profileId: string
  name: string
  type: AccountType
  /** Instituição em texto livre (ex.: nome do banco). Opcional. */
  institution?: string
  color: string
  /** Chave do ícone (ver ACCOUNT_ICONS na interface). */
  icon: string
  /** Saldo inicial em centavos; pode ser negativo (fatura, cheque especial). */
  initialBalanceCents: number
  /** Data (AAAA-MM-DD) a que o saldo inicial se refere. */
  initialBalanceDate: string
  /** Só cartão de crédito. */
  closingDay?: number
  dueDay?: number
  creditLimitCents?: number
  archived: boolean
  createdAt: string
  updatedAt: string
}

export type TransactionType = 'income' | 'expense' | 'transfer'
export type TransactionStatus = 'paid' | 'pending'
export type TransactionOrigin = 'manual' | 'imported' | 'recurring' | 'installment'

export interface Transaction {
  id: string
  profileId: string
  type: TransactionType
  /** Sempre positivo, em centavos. */
  amountCents: number
  /** Data do lançamento (AAAA-MM-DD). */
  date: string
  accountId: string
  /** Só transferência: conta de destino. */
  destinationAccountId?: string
  /** Receita/despesa; transferência não tem categoria. */
  categoryId?: string
  description: string
  observation?: string
  tags: string[]
  status: TransactionStatus
  origin: TransactionOrigin
  // Preparação para a importação (Etapa 4) — sem uso na Etapa 2:
  /** Impressão digital para deduplicação de extrato. */
  fingerprint?: string
  /** Documento/identificador informado pelo banco. */
  documentId?: string
  /** Descrição original do banco, preservada separada da edição do usuário. */
  originalDescription?: string
  /** Data em que o lançamento aparece no extrato, se diferente da data real. */
  statementDate?: string
  /** Importação que criou o lançamento (para histórico/desfazer). */
  importId?: string
  /** Importado sem categoria reconhecível: fica na fila "a revisar". */
  needsReview?: boolean
  /**
   * Pagamento de fatura de cartão (importado do extrato do cartão como
   * crédito, ou da conta corrente como débito): mexe no saldo das contas,
   * mas NÃO é receita nem despesa — a despesa já foi contada na compra.
   * Fica fora dos totais de entradas/saídas e das categorias.
   */
  cardPayment?: boolean
  // Etapa 5 — parcelas, recorrências e metas:
  /** Série de parcelas a que o lançamento pertence. */
  seriesId?: string
  /** Número desta parcela (1..N) e total de parcelas da série. */
  installmentNumber?: number
  installmentTotal?: number
  /** Recorrência que gerou o lançamento. */
  recurrenceId?: string
  /** Identidade da ocorrência: `${recurrenceId}:${date}`. */
  occurrenceKey?: string
  /** Meta a que o aporte (transferência) pertence. */
  goalId?: string
  createdAt: string
  updatedAt: string
}

export const ACCOUNT_COLORS = [
  '#8B5CF6',
  '#A3E635',
  '#38BDF8',
  '#FB7185',
  '#FBBF24',
  '#34D399',
  '#F472B6',
  '#94A3B8',
] as const

export const ACCOUNT_ICON_KEYS = [
  'landmark',
  'piggy-bank',
  'credit-card',
  'wallet',
  'trending-up',
  'smartphone',
  'circle',
] as const

/** Hoje em AAAA-MM-DD no fuso do aparelho. */
export function todayISO(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function isValidISODate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  return (
    date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d
  )
}

/** "2026-12-29" -> "29/12/2026" */
export function formatDateBR(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

/**
 * Converte texto digitado em centavos. Aceita "1.234,56", "1234,56",
 * "1234.56", "R$ 50" e sinal negativo (saldo inicial). Retorna null se inválido.
 */
export function parseMoneyToCents(text: string): number | null {
  let value = text.trim().replace(/R\$\s*/gi, '').replace(/\s+/g, '')
  if (!value) return null
  const negative = value.startsWith('-')
  if (negative || value.startsWith('+')) value = value.slice(1)
  if (!/^[\d.,]+$/.test(value)) return null
  if (value.includes(',')) {
    // Vírgula é o separador decimal; pontos são milhar.
    value = value.replace(/\./g, '').replace(',', '.')
  } else if (/^\d{1,3}(\.\d{3})+$/.test(value)) {
    // Só pontos em grupos de milhar: "1.234" = mil duzentos e trinta e quatro.
    value = value.replace(/\./g, '')
  }
  const amount = Number(value)
  if (!Number.isFinite(amount)) return null
  const cents = Math.round(amount * 100)
  return negative ? -cents : cents
}

/** Centavos -> texto editável "1.234,56" (sem símbolo). */
export function centsToInput(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const absolute = Math.abs(cents)
  const reais = Math.floor(absolute / 100)
  const rest = String(absolute % 100).padStart(2, '0')
  return `${sign}${reais.toLocaleString('pt-BR')},${rest}`
}

export function normalizeTags(text: string): string[] {
  const seen = new Set<string>()
  for (const raw of text.split(/[,\n]/)) {
    const tag = raw.trim().toLowerCase().replace(/^#+/, '')
    if (tag) seen.add(tag.slice(0, 30))
    if (seen.size >= 10) break
  }
  return [...seen]
}

/**
 * Saldo atual da conta: saldo inicial + lançamentos pagos a partir da data
 * do saldo inicial. Lançamento anterior a essa data já está refletido no
 * saldo inicial, então não conta de novo.
 */
export function accountBalanceCents(
  account: Account,
  transactions: Transaction[],
): number {
  let balance = account.initialBalanceCents
  for (const tx of transactions) {
    if (tx.status !== 'paid') continue
    if (tx.date < account.initialBalanceDate) continue
    if (tx.type === 'income' && tx.accountId === account.id) {
      balance += tx.amountCents
    } else if (tx.type === 'expense' && tx.accountId === account.id) {
      balance -= tx.amountCents
    } else if (tx.type === 'transfer') {
      if (tx.accountId === account.id) balance -= tx.amountCents
      if (tx.destinationAccountId === account.id) balance += tx.amountCents
    }
  }
  return balance
}

/** Soma dos saldos das contas não arquivadas. */
export function totalBalanceCents(
  accounts: Account[],
  transactions: Transaction[],
): number {
  return accounts
    .filter((account) => !account.archived)
    .reduce(
      (sum, account) => sum + accountBalanceCents(account, transactions),
      0,
    )
}

export interface PeriodTotals {
  incomeCents: number
  expenseCents: number
  resultCents: number
  pendingIncomeCents: number
  pendingExpenseCents: number
  count: number
}

/** Totais realizados (pagos) + pendentes separados. Transferência fora. */
export function periodTotals(transactions: Transaction[]): PeriodTotals {
  const totals: PeriodTotals = {
    incomeCents: 0,
    expenseCents: 0,
    resultCents: 0,
    pendingIncomeCents: 0,
    pendingExpenseCents: 0,
    count: transactions.length,
  }
  for (const tx of transactions) {
    if (tx.cardPayment) continue // pagamento de fatura não é entrada/saída
    if (tx.type === 'income') {
      if (tx.status === 'paid') totals.incomeCents += tx.amountCents
      else totals.pendingIncomeCents += tx.amountCents
    } else if (tx.type === 'expense') {
      if (tx.status === 'paid') totals.expenseCents += tx.amountCents
      else totals.pendingExpenseCents += tx.amountCents
    }
  }
  totals.resultCents = totals.incomeCents - totals.expenseCents
  return totals
}

export interface FinancialMonth {
  /** Primeiro dia do mês financeiro (AAAA-MM-DD), inclusive. */
  start: string
  /** Primeiro dia do próximo mês financeiro, exclusive. */
  endExclusive: string
  /** Rótulo amigável, ex.: "dezembro de 2026" ou "29/12 a 28/01". */
  label: string
}

function isoOf(year: number, monthIndex: number, day: number): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${year}-${pad(monthIndex + 1)}-${pad(day)}`
}

/**
 * Mês financeiro que contém `referenceISO`, começando no dia `startDay`
 * (1–28) do perfil. Com startDay 1, é o mês do calendário.
 */
export function financialMonthOf(
  referenceISO: string,
  startDay: number,
): FinancialMonth {
  const day = Math.min(28, Math.max(1, startDay))
  const [year, month, refDay] = referenceISO.split('-').map(Number)
  // Mês (índice) em que o período atual começou.
  const startMonthIndex = refDay >= day ? month - 1 : month - 2
  const startDate = new Date(year, startMonthIndex, day)
  const endDate = new Date(year, startMonthIndex + 1, day)
  const start = isoOf(startDate.getFullYear(), startDate.getMonth(), day)
  const endExclusive = isoOf(endDate.getFullYear(), endDate.getMonth(), day)
  const label =
    day === 1
      ? startDate
          .toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
          .replace(/^./, (letter) => letter.toUpperCase())
      : `${formatDateBR(start).slice(0, 5)} a ${formatDateBR(
          isoOf(endDate.getFullYear(), endDate.getMonth(), day - 1 < 1 ? 1 : day - 1),
        ).slice(0, 5)} · mês financeiro`
  return { start, endExclusive, label }
}

/** Desloca o mês financeiro: pega um dia dentro do mês vizinho e recalcula. */
export function shiftFinancialMonth(
  month: FinancialMonth,
  startDay: number,
  delta: number,
): FinancialMonth {
  const [year, monthNumber, day] = month.start.split('-').map(Number)
  const reference = new Date(year, monthNumber - 1 + delta, day)
  return financialMonthOf(
    isoOf(reference.getFullYear(), reference.getMonth(), reference.getDate()),
    startDay,
  )
}

export function inPeriod(
  tx: Transaction,
  month: FinancialMonth,
): boolean {
  return tx.date >= month.start && tx.date < month.endExclusive
}

export interface MonthReconciliation {
  /** Saldo total (contas ativas do perfil) no começo do mês exibido. */
  openingBalanceCents: number
  /** Entradas − saídas pagas do mês (sem transferência/pagamento de fatura). */
  resultCents: number
  /**
   * O que mexeu no saldo sem ser entrada/saída do mês: saldo inicial de
   * conta que entrou no meio do mês, lançamento anterior à data do saldo
   * inicial, pagamento de fatura de um lado só etc. Zero no caso comum.
   */
  otherMovementsCents: number
  /** Saldo total no fim do mês exibido. */
  closingBalanceCents: number
}

/**
 * Saldo total das contas ativas do perfil "antes de" `cutoff` (exclusive):
 * saldo inicial das contas cuja data de referência já chegou + lançamentos
 * pagos com data anterior ao corte (e não anteriores ao saldo inicial,
 * como em `accountBalanceCents`).
 *
 * `includeInitialOnCutoff` distingue os dois cortes da reconciliação:
 * no começo do mês, saldo inicial datado do primeiro dia já é o saldo de
 * abertura; no fim do mês, saldo inicial datado do primeiro dia do mês
 * seguinte ainda não entrou.
 */
function totalBalanceBeforeCents(
  profileId: string,
  accounts: Account[],
  transactions: Transaction[],
  cutoff: string,
  includeInitialOnCutoff: boolean,
): number {
  let total = 0
  for (const account of accounts) {
    if (account.profileId !== profileId || account.archived) continue
    const initialArrived = includeInitialOnCutoff
      ? account.initialBalanceDate <= cutoff
      : account.initialBalanceDate < cutoff
    if (!initialArrived) continue
    total += account.initialBalanceCents
    for (const tx of transactions) {
      if (tx.profileId !== profileId || tx.status !== 'paid') continue
      if (tx.date < account.initialBalanceDate || tx.date >= cutoff) continue
      if (tx.type === 'income' && tx.accountId === account.id) {
        total += tx.amountCents
      } else if (tx.type === 'expense' && tx.accountId === account.id) {
        total -= tx.amountCents
      } else if (tx.type === 'transfer') {
        if (tx.accountId === account.id) total -= tx.amountCents
        if (tx.destinationAccountId === account.id) total += tx.amountCents
      }
    }
  }
  return total
}

/**
 * Reconciliação do mês exibido no dashboard, para a conta fechar na tela:
 * saldo no começo do mês + resultado do mês + outros movimentos =
 * saldo no fim do mês. Abertura e fechamento vêm dos dados reais
 * (saldos iniciais + pagos até cada corte), nunca de "saldo atual −
 * resultado". Transferência interna e pagamento de fatura com os dois
 * lados registrados têm efeito líquido zero e caem em "outros" = 0.
 */
export function monthReconciliation(
  profileId: string,
  accounts: Account[],
  transactions: Transaction[],
  month: FinancialMonth,
): MonthReconciliation {
  const openingBalanceCents = totalBalanceBeforeCents(
    profileId,
    accounts,
    transactions,
    month.start,
    true,
  )
  const closingBalanceCents = totalBalanceBeforeCents(
    profileId,
    accounts,
    transactions,
    month.endExclusive,
    false,
  )
  const resultCents = periodTotals(
    transactions.filter(
      (tx) => tx.profileId === profileId && inPeriod(tx, month),
    ),
  ).resultCents
  return {
    openingBalanceCents,
    resultCents,
    otherMovementsCents:
      closingBalanceCents - openingBalanceCents - resultCents,
    closingBalanceCents,
  }
}

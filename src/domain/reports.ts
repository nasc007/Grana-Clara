/**
 * Agregações da Etapa 3: dashboard e relatórios.
 *
 * Regras (as mesmas da Etapa 2):
 * - só lançamento **pago** entra nos totais realizados; pendente é separado;
 * - transferência nunca entra em entradas/saídas nem em categoria;
 * - dinheiro em centavos; percentuais são derivados, nunca guardados.
 */

import {
  accountDisplayName,
  financialMonthOf,
  formatDateBR,
  periodTotals,
  shiftFinancialMonth,
  todayISO,
  type Account,
  type FinancialMonth,
  type Transaction,
} from './finance'
import { formatBRL, type Category } from './profile'

export interface DateRange {
  /** Primeiro dia (AAAA-MM-DD), inclusive. */
  start: string
  /** Primeiro dia fora do período (AAAA-MM-DD), exclusive. */
  endExclusive: string
  label: string
}

export function rangeOfMonth(month: FinancialMonth): DateRange {
  return { start: month.start, endExclusive: month.endExclusive, label: month.label }
}

export function inRange(tx: Transaction, range: DateRange): boolean {
  return tx.date >= range.start && tx.date < range.endExclusive
}

export function transactionsInRange(
  transactions: Transaction[],
  range: DateRange,
): Transaction[] {
  return transactions.filter((tx) => inRange(tx, range))
}

function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const date = new Date(y, m - 1, d + days)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Quantos dias o período tem (endExclusive - start). */
export function daysInRange(range: DateRange): number {
  const start = new Date(`${range.start}T12:00:00`)
  const end = new Date(`${range.endExclusive}T12:00:00`)
  return Math.max(1, Math.round((end.getTime() - start.getTime()) / 86_400_000))
}

export type ReportPeriodKind = 'month' | 'quarter' | 'year' | 'custom'

/**
 * Período do relatório a partir do mês financeiro âncora:
 * mês = 1 mês financeiro; trimestre = 3; ano = 12 (terminando na âncora).
 * Personalizado usa as datas escolhidas (fim inclusive na tela).
 */
export function reportRange(
  kind: ReportPeriodKind,
  anchorMonth: FinancialMonth,
  monthStartDay: number,
  custom?: { start: string; end: string },
): DateRange {
  if (kind === 'custom') {
    const start = custom?.start || anchorMonth.start
    const end = custom?.end || addDaysISO(anchorMonth.endExclusive, -1)
    const [from, to] = start <= end ? [start, end] : [end, start]
    return {
      start: from,
      endExclusive: addDaysISO(to, 1),
      label: `${formatDateBR(from)} a ${formatDateBR(to)}`,
    }
  }
  const months = kind === 'month' ? 1 : kind === 'quarter' ? 3 : 12
  const first = shiftFinancialMonth(anchorMonth, monthStartDay, -(months - 1))
  const label =
    kind === 'month'
      ? anchorMonth.label
      : `${formatDateBR(first.start)} a ${formatDateBR(addDaysISO(anchorMonth.endExclusive, -1))}`
  return { start: first.start, endExclusive: anchorMonth.endExclusive, label }
}

// ------------------------------------------------------------- categorias

export interface CategoryTotal {
  categoryId: string
  name: string
  color: string
  totalCents: number
  count: number
  /** Participação no total do tipo (0–100). */
  percent: number
}

/** Totais pagos por categoria de um tipo, do maior para o menor. */
export function categoryTotals(
  transactions: Transaction[],
  categories: Category[],
  kind: 'income' | 'expense',
): CategoryTotal[] {
  const byId = new Map<string, { totalCents: number; count: number }>()
  let grandTotal = 0
  for (const tx of transactions) {
    if (tx.type !== kind || tx.status !== 'paid' || tx.cardPayment) continue
    const key = tx.categoryId ?? ''
    const current = byId.get(key) ?? { totalCents: 0, count: 0 }
    current.totalCents += tx.amountCents
    current.count += 1
    byId.set(key, current)
    grandTotal += tx.amountCents
  }
  return [...byId.entries()]
    .map(([categoryId, value]) => {
      const category = categories.find((item) => item.id === categoryId)
      return {
        categoryId,
        name: category?.name ?? 'Sem categoria',
        color: category?.color ?? '#94A3B8',
        totalCents: value.totalCents,
        count: value.count,
        percent: grandTotal > 0 ? (value.totalCents / grandTotal) * 100 : 0,
      }
    })
    .sort((a, b) => b.totalCents - a.totalCents)
}

// ----------------------------------------------------------------- contas

export interface AccountTotal {
  accountId: string
  name: string
  color: string
  incomeCents: number
  expenseCents: number
  resultCents: number
  transferInCents: number
  transferOutCents: number
  count: number
}

/** Movimento pago por conta no período; transferência aparece separada. */
export function accountTotals(
  transactions: Transaction[],
  accounts: Account[],
): AccountTotal[] {
  const totals = new Map<string, AccountTotal>()
  const ensure = (accountId: string): AccountTotal => {
    let current = totals.get(accountId)
    if (!current) {
      const account = accounts.find((item) => item.id === accountId)
      current = {
        accountId,
        name: account ? accountDisplayName(account) : 'Conta removida',
        color: account?.color ?? '#94A3B8',
        incomeCents: 0,
        expenseCents: 0,
        resultCents: 0,
        transferInCents: 0,
        transferOutCents: 0,
        count: 0,
      }
      totals.set(accountId, current)
    }
    return current
  }
  for (const tx of transactions) {
    if (tx.status !== 'paid') continue
    if (tx.cardPayment) {
      // Pagamento de fatura aparece como transferência no movimento da conta.
      if (tx.type === 'income') ensure(tx.accountId).transferInCents += tx.amountCents
      else if (tx.type === 'expense') ensure(tx.accountId).transferOutCents += tx.amountCents
      continue
    }
    if (tx.type === 'income') {
      const item = ensure(tx.accountId)
      item.incomeCents += tx.amountCents
      item.count += 1
    } else if (tx.type === 'expense') {
      const item = ensure(tx.accountId)
      item.expenseCents += tx.amountCents
      item.count += 1
    } else {
      ensure(tx.accountId).transferOutCents += tx.amountCents
      if (tx.destinationAccountId) {
        ensure(tx.destinationAccountId).transferInCents += tx.amountCents
      }
    }
  }
  for (const item of totals.values()) {
    item.resultCents = item.incomeCents - item.expenseCents
  }
  return [...totals.values()].sort(
    (a, b) => b.expenseCents + b.incomeCents - (a.expenseCents + a.incomeCents),
  )
}

// -------------------------------------------------------------- comparações

export interface TotalsComparison {
  incomeDeltaCents: number
  expenseDeltaCents: number
  resultDeltaCents: number
  /** Variação % vs. período anterior; null quando o anterior era zero. */
  incomePercent: number | null
  expensePercent: number | null
}

function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return null
  return ((current - previous) / Math.abs(previous)) * 100
}

export function compareWithPrevious(
  current: Transaction[],
  previous: Transaction[],
): TotalsComparison {
  const now = periodTotals(current)
  const before = periodTotals(previous)
  return {
    incomeDeltaCents: now.incomeCents - before.incomeCents,
    expenseDeltaCents: now.expenseCents - before.expenseCents,
    resultDeltaCents: now.resultCents - before.resultCents,
    incomePercent: percentChange(now.incomeCents, before.incomeCents),
    expensePercent: percentChange(now.expenseCents, before.expenseCents),
  }
}

// -------------------------------------------------------- evolução no mês

export interface CumulativePoint {
  date: string
  incomeCents: number
  expenseCents: number
  resultCents: number
}

/**
 * Entradas e saídas acumuladas dia a dia dentro do mês financeiro,
 * só com lançamentos pagos. Um ponto por dia do mês.
 */
export function cumulativeByDay(
  transactions: Transaction[],
  month: FinancialMonth,
): CumulativePoint[] {
  const paid = transactions.filter(
    (tx) => tx.status === 'paid' && tx.type !== 'transfer' && !tx.cardPayment,
  )
  const points: CumulativePoint[] = []
  let income = 0
  let expense = 0
  for (
    let date = month.start;
    date < month.endExclusive;
    date = addDaysISO(date, 1)
  ) {
    for (const tx of paid) {
      if (tx.date !== date) continue
      if (tx.type === 'income') income += tx.amountCents
      else expense += tx.amountCents
    }
    points.push({
      date,
      incomeCents: income,
      expenseCents: expense,
      resultCents: income - expense,
    })
  }
  return points
}

export interface MonthlyEvolutionPoint {
  label: string
  incomeCents: number
  expenseCents: number
  resultCents: number
}

/** Entradas × saídas dos últimos `months` meses financeiros até a âncora. */
export function monthlyEvolution(
  transactions: Transaction[],
  anchorMonth: FinancialMonth,
  monthStartDay: number,
  months = 6,
): MonthlyEvolutionPoint[] {
  const points: MonthlyEvolutionPoint[] = []
  for (let offset = months - 1; offset >= 0; offset -= 1) {
    const month = shiftFinancialMonth(anchorMonth, monthStartDay, -offset)
    const totals = periodTotals(transactionsInRange(transactions, rangeOfMonth(month)))
    points.push({
      label: month.label,
      incomeCents: totals.incomeCents,
      expenseCents: totals.expenseCents,
      resultCents: totals.resultCents,
    })
  }
  return points
}

// ----------------------------------------------------------------- resumo

export interface ReportSummary {
  range: DateRange
  incomeCents: number
  expenseCents: number
  resultCents: number
  pendingIncomeCents: number
  pendingExpenseCents: number
  count: number
  /** Despesas pagas divididas pelos dias já decorridos do período. */
  dailyAverageExpenseCents: number
  daysCounted: number
}

export function reportSummary(
  transactions: Transaction[],
  range: DateRange,
  today = todayISO(),
): ReportSummary {
  const inPeriod = transactionsInRange(transactions, range)
  const totals = periodTotals(inPeriod)
  const totalDays = daysInRange(range)
  // Média honesta: se o período ainda está correndo, divide só pelos dias
  // já decorridos; período futuro conta 1 dia para não dividir por zero.
  const elapsed =
    today < range.start
      ? 1
      : today >= range.endExclusive
        ? totalDays
        : daysInRange({ ...range, endExclusive: addDaysISO(today, 1) })
  return {
    range,
    incomeCents: totals.incomeCents,
    expenseCents: totals.expenseCents,
    resultCents: totals.resultCents,
    pendingIncomeCents: totals.pendingIncomeCents,
    pendingExpenseCents: totals.pendingExpenseCents,
    count: inPeriod.length,
    dailyAverageExpenseCents: Math.round(totals.expenseCents / elapsed),
    daysCounted: elapsed,
  }
}

/** Maiores despesas pagas do período, da maior para a menor. */
export function largestExpenses(
  transactions: Transaction[],
  limit = 10,
): Transaction[] {
  return transactions
    .filter((tx) => tx.type === 'expense' && tx.status === 'paid' && !tx.cardPayment)
    .sort((a, b) => b.amountCents - a.amountCents || b.date.localeCompare(a.date))
    .slice(0, limit)
}

/** Pendentes ordenados por vencimento (data), vencidos primeiro. */
export function pendingByDueDate(transactions: Transaction[]): Transaction[] {
  return transactions
    .filter((tx) => tx.status === 'pending' && tx.type !== 'transfer')
    .sort((a, b) => a.date.localeCompare(b.date) || b.amountCents - a.amountCents)
}

/**
 * % consumido do mês: despesas pagas ÷ entradas pagas.
 * Sem entradas não há percentual honesto — retorna null (nada de dividir
 * por zero nem inventar 0%/100%).
 */
export function consumedPercent(
  incomeCents: number,
  expenseCents: number,
): number | null {
  if (incomeCents <= 0) return null
  return (expenseCents / incomeCents) * 100
}

/** Saudação da tela inicial pelo horário do aparelho. */
export function greetingForHour(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Bom dia'
  if (hour >= 12 && hour < 18) return 'Boa tarde'
  return 'Boa noite'
}

// ---------------------------------------------------------------- recortes

/**
 * Recorte do relatório: padrão "all" (visão geral) ou uma fatia escolhida
 * pela pessoa — cartão, categoria, conta, entradas, saídas, Pix/
 * transferências ou pendentes. Combina com qualquer período.
 */
export type ReportFilter =
  | { kind: 'all' }
  | { kind: 'card' }
  | { kind: 'category'; categoryId: string }
  | { kind: 'account'; accountId: string }
  | { kind: 'income' }
  | { kind: 'expense' }
  | { kind: 'pix' }
  | { kind: 'pending' }

export const REPORT_FILTER_ALL: ReportFilter = { kind: 'all' }

function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

/** Pix é distinguível pela descrição do banco; transferência é tipo próprio. */
export function isPixOrTransfer(tx: Transaction): boolean {
  if (tx.type === 'transfer') return true
  const haystack = normalizeText(
    `${tx.description} ${tx.originalDescription ?? ''}`,
  )
  return /(^|[^a-z])pix([^a-z]|$)/.test(haystack)
}

export function filterTransactions(
  transactions: Transaction[],
  filter: ReportFilter,
  accounts: Account[],
): Transaction[] {
  switch (filter.kind) {
    case 'all':
      return transactions
    case 'card': {
      const cardIds = new Set(
        accounts
          .filter((account) => account.type === 'credit_card')
          .map((account) => account.id),
      )
      return transactions.filter(
        (tx) =>
          cardIds.has(tx.accountId) ||
          (tx.destinationAccountId !== undefined &&
            cardIds.has(tx.destinationAccountId)),
      )
    }
    case 'category':
      return transactions.filter((tx) => tx.categoryId === filter.categoryId)
    case 'account':
      return transactions.filter(
        (tx) =>
          tx.accountId === filter.accountId ||
          tx.destinationAccountId === filter.accountId,
      )
    case 'income':
      return transactions.filter((tx) => tx.type === 'income')
    case 'expense':
      return transactions.filter((tx) => tx.type === 'expense')
    case 'pix':
      return transactions.filter(isPixOrTransfer)
    case 'pending':
      return transactions.filter((tx) => tx.status === 'pending')
  }
}

export function reportFilterLabel(
  filter: ReportFilter,
  categories: Category[],
  accounts: Account[],
): string {
  switch (filter.kind) {
    case 'all':
      return 'Todos'
    case 'card':
      return 'Gastos com cartão'
    case 'category': {
      const category = categories.find((item) => item.id === filter.categoryId)
      return category ? `Categoria: ${category.name}` : 'Categoria'
    }
    case 'account': {
      const account = accounts.find((item) => item.id === filter.accountId)
      return account ? `Conta: ${accountDisplayName(account)}` : 'Conta'
    }
    case 'income':
      return 'Só entradas'
    case 'expense':
      return 'Só saídas'
    case 'pix':
      return 'Pix e transferências'
    case 'pending':
      return 'Pendentes'
  }
}

/** Serialização simples para lembrar a última escolha no aparelho. */
export function reportFilterToValue(filter: ReportFilter): string {
  switch (filter.kind) {
    case 'category':
      return `category:${filter.categoryId}`
    case 'account':
      return `account:${filter.accountId}`
    default:
      return filter.kind
  }
}

export function reportFilterFromValue(
  value: string | null,
  categories: Category[],
  accounts: Account[],
): ReportFilter {
  if (!value) return REPORT_FILTER_ALL
  if (value.startsWith('category:')) {
    const categoryId = value.slice('category:'.length)
    return categories.some((item) => item.id === categoryId)
      ? { kind: 'category', categoryId }
      : REPORT_FILTER_ALL
  }
  if (value.startsWith('account:')) {
    const accountId = value.slice('account:'.length)
    return accounts.some((item) => item.id === accountId)
      ? { kind: 'account', accountId }
      : REPORT_FILTER_ALL
  }
  const kinds = ['card', 'income', 'expense', 'pix', 'pending'] as const
  const kind = kinds.find((item) => item === value)
  return kind ? { kind } : REPORT_FILTER_ALL
}

// ------------------------------------------------------------- exportação

export interface ReportData {
  profileName: string
  /** Nome do recorte aplicado ("Todos" no padrão). */
  filterLabel: string
  summary: ReportSummary
  expenseCategories: CategoryTotal[]
  incomeCategories: CategoryTotal[]
  accounts: AccountTotal[]
  largest: Transaction[]
  transactions: Transaction[]
  categoryName: (id?: string) => string
  accountName: (id?: string) => string
}

export function buildReportData(input: {
  profileName: string
  range: DateRange
  transactions: Transaction[]
  categories: Category[]
  accounts: Account[]
  today?: string
  /** Recorte escolhido; omitido = padrão "Todos". */
  filter?: ReportFilter
}): ReportData {
  const filter = input.filter ?? REPORT_FILTER_ALL
  const filtered = filterTransactions(input.transactions, filter, input.accounts)
  const inPeriod = transactionsInRange(filtered, input.range)
  const categoryName = (id?: string) =>
    input.categories.find((item) => item.id === id)?.name ?? 'Sem categoria'
  const accountName = (id?: string) => {
    const account = input.accounts.find((item) => item.id === id)
    return account ? accountDisplayName(account) : 'Conta'
  }
  return {
    profileName: input.profileName,
    filterLabel: reportFilterLabel(filter, input.categories, input.accounts),
    summary: reportSummary(filtered, input.range, input.today),
    expenseCategories: categoryTotals(inPeriod, input.categories, 'expense'),
    incomeCategories: categoryTotals(inPeriod, input.categories, 'income'),
    accounts: accountTotals(inPeriod, input.accounts),
    largest: largestExpenses(inPeriod),
    transactions: [...inPeriod].sort(
      (a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt),
    ),
    categoryName,
    accountName,
  }
}

function csvCell(value: string | number): string {
  const text = String(value)
  return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function csvMoney(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',')
}

const TYPE_LABELS: Record<Transaction['type'], string> = {
  income: 'Receita',
  expense: 'Despesa',
  transfer: 'Transferência',
}

/** Planilha CSV (separador ; e decimais com vírgula, abre direto no Excel). */
export function reportToCsv(report: ReportData): string {
  const lines: string[] = []
  const push = (...cells: Array<string | number>) =>
    lines.push(cells.map(csvCell).join(';'))
  const { summary } = report

  push('Grana Clara — relatório financeiro')
  push('Perfil', report.profileName)
  push('Recorte', report.filterLabel)
  push('Período', summary.range.label)
  push('Entradas (pagas)', csvMoney(summary.incomeCents))
  push('Saídas (pagas)', csvMoney(summary.expenseCents))
  push('Resultado do período', csvMoney(summary.resultCents))
  push('Média diária de despesas', csvMoney(summary.dailyAverageExpenseCents))
  push('Pendente a receber', csvMoney(summary.pendingIncomeCents))
  push('Pendente a pagar', csvMoney(summary.pendingExpenseCents))
  push('')
  push('Despesas por categoria', 'Valor (R$)', '% das despesas', 'Lançamentos')
  for (const item of report.expenseCategories) {
    push(item.name, csvMoney(item.totalCents), item.percent.toFixed(1).replace('.', ','), item.count)
  }
  push('')
  push('Receitas por categoria', 'Valor (R$)', '% das receitas', 'Lançamentos')
  for (const item of report.incomeCategories) {
    push(item.name, csvMoney(item.totalCents), item.percent.toFixed(1).replace('.', ','), item.count)
  }
  push('')
  push('Por conta', 'Entradas (R$)', 'Saídas (R$)', 'Resultado (R$)', 'Transferências recebidas (R$)', 'Transferências enviadas (R$)')
  for (const item of report.accounts) {
    push(
      item.name,
      csvMoney(item.incomeCents),
      csvMoney(item.expenseCents),
      csvMoney(item.resultCents),
      csvMoney(item.transferInCents),
      csvMoney(item.transferOutCents),
    )
  }
  push('')
  push('Lançamentos do período')
  push('Data', 'Tipo', 'Descrição', 'Categoria', 'Conta', 'Destino', 'Valor (R$)', 'Situação', 'Tags')
  for (const tx of report.transactions) {
    push(
      formatDateBR(tx.date),
      TYPE_LABELS[tx.type],
      tx.description,
      tx.type === 'transfer' ? '' : report.categoryName(tx.categoryId),
      report.accountName(tx.accountId),
      tx.type === 'transfer' ? report.accountName(tx.destinationAccountId) : '',
      csvMoney(tx.type === 'expense' ? -tx.amountCents : tx.amountCents),
      tx.status === 'paid' ? 'Pago' : 'Pendente',
      tx.tags.join(', '),
    )
  }
  // BOM para o Excel reconhecer os acentos.
  return `﻿${lines.join('\r\n')}\r\n`
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** HTML claro para imprimir/salvar em PDF pelo próprio aparelho. */
export function reportToHtml(report: ReportData): string {
  const { summary } = report
  const categoryRows = (items: CategoryTotal[]) =>
    items.length === 0
      ? '<tr><td colspan="3">Sem lançamentos pagos no período.</td></tr>'
      : items
          .map(
            (item) =>
              `<tr><td>${escapeHtml(item.name)}</td><td class="num">${formatBRL(item.totalCents)}</td><td class="num">${item.percent.toFixed(1).replace('.', ',')}%</td></tr>`,
          )
          .join('')
  const accountRows =
    report.accounts.length === 0
      ? '<tr><td colspan="4">Sem movimento pago no período.</td></tr>'
      : report.accounts
          .map(
            (item) =>
              `<tr><td>${escapeHtml(item.name)}</td><td class="num">${formatBRL(item.incomeCents)}</td><td class="num">${formatBRL(item.expenseCents)}</td><td class="num">${formatBRL(item.resultCents)}</td></tr>`,
          )
          .join('')
  const largestRows =
    report.largest.length === 0
      ? '<tr><td colspan="3">Sem despesas pagas no período.</td></tr>'
      : report.largest
          .map(
            (tx) =>
              `<tr><td>${formatDateBR(tx.date)}</td><td>${escapeHtml(tx.description)} · ${escapeHtml(report.categoryName(tx.categoryId))}</td><td class="num">${formatBRL(tx.amountCents)}</td></tr>`,
          )
          .join('')

  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<title>Grana Clara — relatório ${escapeHtml(summary.range.label)}</title>
<style>
  body { font-family: system-ui, sans-serif; color: #141a2e; margin: 32px; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  h2 { font-size: 16px; margin: 28px 0 8px; }
  .muted { color: #5b6378; }
  table { width: 100%; border-collapse: collapse; font-size: 14px; }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid #dde1ee; }
  .num { text-align: right; white-space: nowrap; }
  .cards { display: flex; gap: 12px; flex-wrap: wrap; margin-top: 16px; }
  .card { border: 1px solid #dde1ee; border-radius: 12px; padding: 12px 16px; min-width: 140px; }
  .card b { display: block; font-size: 18px; }
  @media print { body { margin: 12mm; } }
</style></head><body>
<h1>💚 Grana Clara — relatório financeiro</h1>
<p class="muted">Perfil: ${escapeHtml(report.profileName)} · Recorte: ${escapeHtml(report.filterLabel)} · Período: ${escapeHtml(summary.range.label)} · Gerado no aparelho, dados locais.</p>
<div class="cards">
  <div class="card">Entradas<b>${formatBRL(summary.incomeCents)}</b></div>
  <div class="card">Saídas<b>${formatBRL(summary.expenseCents)}</b></div>
  <div class="card">Resultado do período<b>${formatBRL(summary.resultCents)}</b></div>
  <div class="card">Média diária de despesas<b>${formatBRL(summary.dailyAverageExpenseCents)}</b></div>
</div>
<p class="muted">Pendentes fora dos totais: ${formatBRL(summary.pendingIncomeCents)} a receber · ${formatBRL(summary.pendingExpenseCents)} a pagar. Transferências entre contas não entram em entradas/saídas.</p>
<h2>Despesas por categoria</h2>
<table><tr><th>Categoria</th><th class="num">Valor</th><th class="num">%</th></tr>${categoryRows(report.expenseCategories)}</table>
<h2>Receitas por categoria</h2>
<table><tr><th>Categoria</th><th class="num">Valor</th><th class="num">%</th></tr>${categoryRows(report.incomeCategories)}</table>
<h2>Por conta</h2>
<table><tr><th>Conta</th><th class="num">Entradas</th><th class="num">Saídas</th><th class="num">Resultado</th></tr>${accountRows}</table>
<h2>Maiores despesas</h2>
<table><tr><th>Data</th><th>Descrição</th><th class="num">Valor</th></tr>${largestRows}</table>
</body></html>`
}

export { financialMonthOf }

import { useMemo, useState } from 'react'
import {
  ArrowDownLeft,
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  Check,
  Eye,
  EyeOff,
  PiggyBank,
  Plus,
  Search,
  Target,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  Minus,
} from 'lucide-react'
import {
  ACCOUNT_TYPE_LABELS,
  accountBalanceCents,
  accountDisplayName,
  financialMonthOf,
  formatDateBR,
  monthReconciliation,
  periodTotals,
  shiftFinancialMonth,
  todayISO,
  totalBalanceCents,
  type FinancialMonth,
  type Transaction,
} from './domain/finance'
import { formatBRL, type Profile } from './domain/profile'
import {
  buildReportData,
  categoryTotals,
  compareWithPrevious,
  consumedPercent,
  cumulativeByDay,
  filterTransactions,
  largestExpenses,
  monthlyEvolution,
  pendingByDueDate,
  rangeOfMonth,
  reportFilterFromValue,
  reportFilterLabel,
  reportFilterToValue,
  reportRange,
  reportToCsv,
  reportToHtml,
  transactionsInRange,
  type CategoryTotal,
  type ReportFilter,
  type ReportPeriodKind,
} from './domain/reports'
import {
  AccountIcon,
  TransactionRow,
  transactionMatchesSearch,
  type FinanceData,
} from './finance-ui'
import { setTransactionStatus } from './application/planning'
import { goalProgress } from './domain/planning'
import { MoneyTotals } from './money-ui'

// ------------------------------------------------------------------ peças

function MonthNav({
  month,
  onShiftMonth,
}: {
  month: FinancialMonth
  onShiftMonth: (delta: number) => void
}) {
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        aria-label="Mês anterior"
        onClick={() => onShiftMonth(-1)}
        className="rounded-full p-2"
        style={{ background: 'var(--gc-surface-2)' }}
      >
        <ChevronLeft aria-hidden size={20} />
      </button>
      <p className="flex-1 text-center font-black">{month.label}</p>
      <button
        type="button"
        aria-label="Próximo mês"
        onClick={() => onShiftMonth(1)}
        className="rounded-full p-2"
        style={{ background: 'var(--gc-surface-2)' }}
      >
        <ChevronRight aria-hidden size={20} />
      </button>
    </div>
  )
}

function CategoryBars({
  items,
  emptyText,
  format = formatBRL,
}: {
  items: CategoryTotal[]
  emptyText: string
  format?: (cents: number) => string
}) {
  if (items.length === 0) {
    return (
      <p className="py-2 text-sm" style={{ color: 'var(--gc-muted)' }}>
        {emptyText}
      </p>
    )
  }
  const max = Math.max(...items.map((item) => item.totalCents))
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item.categoryId || item.name}>
          <div className="flex items-baseline gap-2 text-sm">
            <span className="min-w-0 flex-1 truncate font-semibold">
              {item.name}
            </span>
            <span style={{ color: 'var(--gc-muted)' }}>
              {item.percent.toFixed(0)}%
            </span>
            <span className="font-black whitespace-nowrap">
              {format(item.totalCents)}
            </span>
          </div>
          <div
            className="mt-1 h-3 overflow-hidden rounded-full"
            style={{ background: 'var(--gc-surface-2)' }}
            role="img"
            aria-label={`${item.name}: ${format(item.totalCents)}, ${item.percent.toFixed(0)} por cento`}
          >
            <div
              className="h-full rounded-full"
              style={{
                width: `${max > 0 ? Math.max(3, (item.totalCents / max) * 100) : 0}%`,
                background: item.color,
              }}
            />
          </div>
        </li>
      ))}
    </ul>
  )
}

function DeltaText({
  label,
  deltaCents,
  percent,
  goodWhenUp,
  hideValues = false,
}: {
  label: string
  deltaCents: number
  percent: number | null
  goodWhenUp: boolean
  hideValues?: boolean
}) {
  const Icon = deltaCents > 0 ? ArrowUpRight : deltaCents < 0 ? ArrowDownRight : Minus
  const good = deltaCents === 0 ? null : deltaCents > 0 === goodWhenUp
  return (
    <p className="flex flex-wrap items-center justify-center gap-x-1 gap-y-0.5 text-center text-[11px] font-semibold">
      <Icon
        aria-hidden
        size={13}
        className={
          good === null
            ? ''
            : good
              ? 'text-[#65a30d] dark:text-[#a3e635]'
              : 'text-[#e11d48] dark:text-[#fb7185]'
        }
      />
      <span style={{ color: 'var(--gc-muted)' }}>
        {label}{' '}
        {deltaCents === 0
          ? 'igual ao mês anterior'
          : hideValues
            ? 'R$ •••• vs. mês anterior'
            : `${deltaCents > 0 ? '+' : '−'}${formatBRL(Math.abs(deltaCents))}${
              percent !== null
                ? ` (${percent > 0 ? '+' : ''}${percent.toFixed(0)}%)`
                : ''
            } vs. mês anterior`}
      </span>
    </p>
  )
}

/** Valor com sinal explícito para somar na reconciliação: +R$ x / −R$ x. */
function signedBRL(cents: number): string {
  return cents > 0 ? `+${formatBRL(cents)}` : formatBRL(cents)
}

function ReconciliationRow({
  label,
  cents,
  signed = false,
  strong = false,
  format,
}: {
  label: string
  cents: number
  signed?: boolean
  strong?: boolean
  format?: (cents: number) => string
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <p
        className={`min-w-0 text-xs ${strong ? 'font-black' : ''}`}
        style={strong ? undefined : { color: 'var(--gc-muted)' }}
      >
        {label}
      </p>
      <p
        className={`whitespace-nowrap tabular-nums ${strong ? 'font-black' : 'font-bold'}`}
        style={{ fontSize: 'clamp(0.8125rem, 4vw, 0.9375rem)' }}
      >
        {format ? format(cents) : signed ? signedBRL(cents) : formatBRL(cents)}
      </p>
    </div>
  )
}

/** Evolução acumulada do mês: linhas de entradas e saídas em SVG próprio. */
function CumulativeChart({
  data,
  month,
  format = formatBRL,
}: {
  data: FinanceData
  month: FinancialMonth
  format?: (cents: number) => string
}) {
  const points = useMemo(
    () => cumulativeByDay(data.transactions, month),
    [data.transactions, month],
  )
  const max = Math.max(
    1,
    ...points.map((point) => Math.max(point.incomeCents, point.expenseCents)),
  )
  const hasMovement = points.some(
    (point) => point.incomeCents > 0 || point.expenseCents > 0,
  )
  if (!hasMovement) {
    return (
      <p className="py-2 text-sm" style={{ color: 'var(--gc-muted)' }}>
        Sem entradas ou saídas pagas neste mês ainda. Lance pelo botão + e a
        curva aparece aqui.
      </p>
    )
  }
  const width = 320
  const height = 140
  const pad = 8
  const x = (index: number) =>
    pad + (index / Math.max(1, points.length - 1)) * (width - pad * 2)
  const y = (cents: number) =>
    height - pad - (cents / max) * (height - pad * 2)
  const line = (pick: (point: (typeof points)[number]) => number) =>
    points.map((point, i) => `${x(i)},${y(pick(point))}`).join(' ')
  const last = points[points.length - 1]

  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full"
        role="img"
        aria-label={`Evolução acumulada do mês: entradas ${format(last.incomeCents)}, saídas ${format(last.expenseCents)}`}
      >
        {[0.25, 0.5, 0.75, 1].map((fraction) => (
          <line
            key={fraction}
            x1={pad}
            x2={width - pad}
            y1={y(max * fraction)}
            y2={y(max * fraction)}
            stroke="var(--gc-border)"
            strokeDasharray="3 4"
          />
        ))}
        <polyline
          points={line((point) => point.incomeCents)}
          fill="none"
          stroke="#a3e635"
          strokeWidth="3"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <polyline
          points={line((point) => point.expenseCents)}
          fill="none"
          stroke="#fb7185"
          strokeWidth="3"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </svg>
      <div
        className="mt-1 flex justify-between text-[11px]"
        style={{ color: 'var(--gc-muted)' }}
      >
        <span>{formatDateBR(month.start).slice(0, 5)}</span>
        <span>máx. {format(max)}</span>
        <span>{formatDateBR(last.date).slice(0, 5)}</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold">
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-[#a3e635]" />
          Entradas {format(last.incomeCents)}
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-[#fb7185]" />
          Saídas {format(last.expenseCents)}
        </span>
      </div>
    </div>
  )
}

// --------------------------------------------------------------- dashboard

export function Dashboard({
  profile,
  data,
  month,
  onShiftMonth,
  onNewTransaction,
  onManageAccounts,
  onSeeTransactions,
  onSeeReports,
  onEditTransaction,
  onChanged,
  onManagePlanning,
}: {
  profile: Profile
  data: FinanceData
  month: FinancialMonth
  onShiftMonth: (delta: number) => void
  onNewTransaction: (type?: 'income' | 'expense') => void
  onManageAccounts: () => void
  onSeeTransactions: (filter?: {
    search?: string
    categoryId?: string
  }) => void
  onSeeReports: () => void
  onEditTransaction: (tx: Transaction) => void
  onChanged?: () => Promise<void>
  onManagePlanning?: () => void
}) {
  const total = totalBalanceCents(data.accounts, data.transactions)
  const monthTx = transactionsInRange(data.transactions, rangeOfMonth(month))
  const totals = periodTotals(monthTx)
  const previousMonth = shiftFinancialMonth(month, profile.monthStartDay, -1)
  const previousTx = transactionsInRange(
    data.transactions,
    rangeOfMonth(previousMonth),
  )
  const comparison = compareWithPrevious(monthTx, previousTx)
  const expenseCategories = categoryTotals(monthTx, data.categories, 'expense')
  const activeAccounts = data.accounts.filter((account) => !account.archived)
  const pending = pendingByDueDate(data.transactions)
  const pendingTotals = periodTotals(pending)
  const recent = data.transactions.slice(0, 5)
  const today = todayISO()
  // Projeção do mês exibido: saldo de hoje + pendentes do mês.
  const monthPending = periodTotals(
    monthTx.filter((tx) => tx.status === 'pending'),
  )
  const projected =
    total + monthPending.pendingIncomeCents - monthPending.pendingExpenseCents
  const reconciliation = monthReconciliation(
    profile.id,
    data.accounts,
    data.transactions,
    month,
  )
  const activeGoals = (data.goals ?? []).filter(
    (goal) => goal.status === 'active',
  )
  const goalsSavedCents = activeGoals.reduce(
    (sum, goal) =>
      sum +
      goalProgress(
        goal,
        (data.goalContributions ?? []).filter(
          (contribution) => contribution.goalId === goal.id,
        ),
        today,
      ).savedCents,
    0,
  )
  const isCurrentMonth =
    financialMonthOf(today, profile.monthStartDay).start === month.start
  const mainBalanceCents = isCurrentMonth
    ? total
    : reconciliation.closingBalanceCents
  const mainBalanceLabel = isCurrentMonth
    ? 'Saldo total das contas hoje'
    : month.start > today
      ? 'Saldo no fim do mês (lançamentos pagos)'
      : 'Saldo no fim do mês'
  const consumed = consumedPercent(totals.incomeCents, totals.expenseCents)
  const [hideValues, setHideValues] = useState<boolean>(() => {
    try {
      return (
        window.localStorage.getItem(
          `grana-clara:ocultar-valores:${profile.id}`,
        ) === '1'
      )
    } catch {
      return false
    }
  })
  const [homeSearch, setHomeSearch] = useState('')
  const searchResults = homeSearch.trim()
    ? monthTx
        .filter((tx) =>
          transactionMatchesSearch(tx, homeSearch, data.categories),
        )
        .slice(0, 5)
    : []
  function toggleHideValues() {
    setHideValues((current) => {
      const next = !current
      try {
        window.localStorage.setItem(
          `grana-clara:ocultar-valores:${profile.id}`,
          next ? '1' : '0',
        )
      } catch {
        // Sem armazenamento local, vale só nesta visita.
      }
      return next
    })
  }
  const money = (cents: number) =>
    hideValues ? 'R$ ••••' : formatBRL(cents)
  const signedMoney = (cents: number) =>
    hideValues ? 'R$ ••••' : signedBRL(cents)

  return (
    <>
      <section
        aria-label={`Resumo de ${month.label}`}
        className="rounded-3xl bg-gradient-to-br from-[#8b5cf6] to-[#0b1020] p-6 text-white"
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Mês anterior"
            onClick={() => onShiftMonth(-1)}
            className="rounded-full bg-white/15 p-1.5"
          >
            <ChevronLeft aria-hidden size={18} />
          </button>
          <p className="flex-1 text-center text-sm font-black">{month.label}</p>
          <button
            type="button"
            aria-label="Próximo mês"
            onClick={() => onShiftMonth(1)}
            className="rounded-full bg-white/15 p-1.5"
          >
            <ChevronRight aria-hidden size={18} />
          </button>
        </div>

        <div className="mt-5 flex items-baseline justify-between gap-3">
          <p className="text-sm text-white/80">Entradas do mês</p>
          <p className="font-black whitespace-nowrap text-[#a3e635] tabular-nums">
            {hideValues ? 'R$ ••••' : `+${formatBRL(totals.incomeCents)}`}
          </p>
        </div>

        <div className="mt-2 flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm text-white/80">{mainBalanceLabel}</p>
            <p
              className="mt-1 font-black tracking-tight whitespace-nowrap tabular-nums"
              style={{ fontSize: 'clamp(1.75rem, 9.5vw, 2.25rem)' }}
            >
              {money(mainBalanceCents)}
            </p>
          </div>
          <button
            type="button"
            onClick={toggleHideValues}
            aria-label={hideValues ? 'Mostrar valores' : 'Ocultar valores'}
            aria-pressed={hideValues}
            className="shrink-0 rounded-full bg-white/15 p-2.5"
          >
            {hideValues ? (
              <EyeOff aria-hidden size={20} />
            ) : (
              <Eye aria-hidden size={20} />
            )}
          </button>
        </div>
        <div className="mt-5">
          <div
            className="h-3 overflow-hidden rounded-full bg-white/15"
            role="progressbar"
            aria-valuenow={
              consumed === null ? 0 : Math.min(100, Math.round(consumed))
            }
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={
              consumed === null
                ? 'Percentual consumido indisponível sem entradas pagas'
                : `${consumed.toFixed(1).replace('.', ',')}% consumido das entradas do mês`
            }
          >
            <div
              className="h-full rounded-full bg-[#a3e635]"
              style={{
                width: `${consumed === null ? 0 : Math.min(100, consumed)}%`,
              }}
            />
          </div>
          <p className="mt-1.5 text-right text-xs font-bold text-[#a3e635]">
            {consumed === null
              ? totals.expenseCents > 0
                ? 'Sem entradas pagas neste mês — sem % consumido'
                : 'Sem entradas nem despesas pagas neste mês ainda'
              : `${consumed.toFixed(1).replace('.', ',')}% consumido`}
          </p>
        </div>

        <div className="mt-4 flex items-baseline justify-between gap-3 border-t border-white/15 pt-4">
          <p className="text-sm text-white/80">Despesas do mês</p>
          <p
            className="font-black whitespace-nowrap text-[#fb7185] tabular-nums"
            style={{ fontSize: 'clamp(1rem, 5vw, 1.25rem)' }}
          >
            {hideValues ? 'R$ ••••' : formatBRL(totals.expenseCents)}
          </p>
        </div>
      </section>

      <button
        type="button"
        onClick={() => onManagePlanning?.()}
        className="w-full rounded-3xl bg-[#0b1020] p-5 text-left text-white dark:border dark:border-[#2a3357]"
        aria-label={
          activeGoals.length === 0
            ? 'Cofrinhos: criar sua primeira meta'
            : `Cofrinhos: ${money(goalsSavedCents)} guardados em ${activeGoals.length} metas`
        }
      >
        <span className="flex items-center gap-2 text-sm font-bold">
          <PiggyBank aria-hidden size={20} className="text-[#a3e635]" />
          Guardado nos cofrinhos
          <span className="ml-auto rounded-full bg-white/15 px-3 py-1 text-xs font-bold">
            {activeGoals.length === 0
              ? 'Criar meta ›'
              : `${activeGoals.length} ${activeGoals.length === 1 ? 'cofrinho' : 'cofrinhos'} ›`}
          </span>
        </span>
        <span
          className="mt-2 block font-black whitespace-nowrap tabular-nums"
          style={{ fontSize: 'clamp(1.5rem, 8vw, 2rem)' }}
        >
          {money(goalsSavedCents)}
        </span>
        {activeGoals.length === 0 && (
          <span className="mt-1 block text-sm text-white/75">
            Crie sua primeira meta e guarde para o que importa.
          </span>
        )}
      </button>

      <section aria-label="Ações rápidas" className="grid grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => onNewTransaction('expense')}
          className="gc-card flex flex-col items-center gap-2 p-4 font-bold"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#fbbf24] text-[#0b1020]">
            <Plus aria-hidden size={26} strokeWidth={3} />
          </span>
          Nova despesa
        </button>
        <button
          type="button"
          onClick={() => onNewTransaction('income')}
          className="gc-card flex flex-col items-center gap-2 p-4 font-bold"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#a3e635] text-[#0b1020]">
            <ArrowDownLeft aria-hidden size={26} strokeWidth={3} />
          </span>
          Nova entrada
        </button>
        <button
          type="button"
          onClick={() => onManagePlanning?.()}
          className="gc-card flex flex-col items-center gap-2 p-4 font-bold"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#8b5cf6] text-white">
            <PiggyBank aria-hidden size={26} />
          </span>
          Metas
        </button>
      </section>

      <button
        type="button"
        onClick={() => onSeeTransactions()}
        className="w-full rounded-full bg-[#0b1020] px-5 py-4 font-black text-white dark:border dark:border-[#2a3357]"
      >
        Ver lançamentos e detalhes do mês ›
      </button>

      <section className="gc-card p-5">
        <h3 className="font-bold">Lançamentos de {month.label}</h3>
        <label className="relative mt-3 block">
          <Search
            aria-hidden
            size={18}
            className="absolute top-1/2 left-3 -translate-y-1/2"
            style={{ color: 'var(--gc-muted)' }}
          />
          <input
            className="gc-input pl-10"
            value={homeSearch}
            onChange={(event) => setHomeSearch(event.target.value)}
            placeholder="Buscar lançamento pelo nome ou valor…"
            aria-label="Buscar lançamento pelo nome ou valor"
            autoComplete="off"
          />
        </label>
        {homeSearch.trim() && (
          searchResults.length === 0 ? (
            <p className="mt-3 text-sm" style={{ color: 'var(--gc-muted)' }}>
              Nada neste mês bate com “{homeSearch.trim()}”.
            </p>
          ) : (
            <>
              <ul
                className="mt-1 divide-y"
                style={{ borderColor: 'var(--gc-border)' }}
              >
                {searchResults.map((tx) => (
                  <TransactionRow
                    key={tx.id}
                    tx={tx}
                    data={data}
                    hideAmount={hideValues}
                    onTap={() => onEditTransaction(tx)}
                  />
                ))}
              </ul>
              <button
                type="button"
                onClick={() => onSeeTransactions({ search: homeSearch })}
                className="mt-2 text-sm font-semibold text-[#8b5cf6]"
              >
                Ver todos os resultados em Lançamentos ›
              </button>
            </>
          )
        )}
        {expenseCategories.length > 0 && (
          <>
            <p
              className="mt-4 text-xs font-bold tracking-wide uppercase"
              style={{ color: 'var(--gc-muted)' }}
            >
              Maiores categorias do mês
            </p>
            <div className="-mx-5 mt-2 flex snap-x gap-3 overflow-x-auto px-5 pb-1">
              {expenseCategories.slice(0, 8).map((item) => (
                <button
                  key={item.categoryId || item.name}
                  type="button"
                  onClick={() =>
                    onSeeTransactions({
                      categoryId: item.categoryId || '__none__',
                    })
                  }
                  className="w-36 shrink-0 snap-start rounded-3xl border p-4 text-left"
                  style={{
                    borderColor: 'var(--gc-border)',
                    background: 'var(--gc-surface-2)',
                  }}
                  aria-label={`Ver lançamentos de ${item.name} neste mês`}
                >
                  <span
                    aria-hidden
                    className="flex h-11 w-11 items-center justify-center rounded-full font-black text-[#0b1020]"
                    style={{ background: item.color }}
                  >
                    {item.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="mt-2 block truncate font-bold">
                    {item.name}
                  </span>
                  <span className="block font-black whitespace-nowrap tabular-nums">
                    {money(item.totalCents)}
                  </span>
                  <span
                    className="block text-xs"
                    style={{ color: 'var(--gc-muted)' }}
                  >
                    {item.percent.toFixed(0)}% das despesas
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
      </section>

      <section
        aria-label={`Detalhes de ${month.label}`}
        className="gc-card p-5"
      >
        <h3 className="font-bold">Detalhes de {month.label}</h3>
        <p className="mb-3 text-xs" style={{ color: 'var(--gc-muted)' }}>
          Como o saldo do mês se forma, do começo ao fim.
        </p>
        <div
          className="space-y-1.5 rounded-2xl p-3"
          style={{ background: 'var(--gc-surface-2)' }}
          aria-label={`Reconciliação de ${month.label}: saldo no começo do mês, resultado do mês e saldo no fim do mês`}
        >
          <ReconciliationRow
            label="Saldo no começo do mês"
            cents={reconciliation.openingBalanceCents}
            format={money}
          />
          <ReconciliationRow
            label="Resultado do mês"
            cents={reconciliation.resultCents}
            signed
            format={signedMoney}
          />
          {reconciliation.otherMovementsCents !== 0 && (
            <>
              <ReconciliationRow
                label="Outros movimentos"
                cents={reconciliation.otherMovementsCents}
                signed
                format={signedMoney}
              />
              <p className="text-[11px]" style={{ color: 'var(--gc-muted)' }}>
                Saldo inicial de conta que entrou no mês ou ajuste fora de
                entradas e saídas.
              </p>
            </>
          )}
          <div
            className="border-t pt-1.5"
            style={{ borderColor: 'var(--gc-border)' }}
          >
            <ReconciliationRow
              label="= Saldo no fim do mês"
              cents={reconciliation.closingBalanceCents}
              strong
              format={money}
            />
          </div>
        </div>

        <p
          className="mt-4 text-xs font-bold tracking-wide uppercase"
          style={{ color: 'var(--gc-muted)' }}
        >
          Comparação com o mês anterior
        </p>
        <div className="mt-1 space-y-1">
          <DeltaText
            label="Entradas"
            deltaCents={comparison.incomeDeltaCents}
            percent={comparison.incomePercent}
            goodWhenUp
            hideValues={hideValues}
          />
          <DeltaText
            label="Saídas"
            deltaCents={comparison.expenseDeltaCents}
            percent={comparison.expensePercent}
            goodWhenUp={false}
            hideValues={hideValues}
          />
        </div>

        {(monthPending.pendingIncomeCents > 0 ||
          monthPending.pendingExpenseCents > 0) && (
          <p
            className="mt-4 rounded-2xl px-3 py-2 text-xs"
            style={{ background: 'var(--gc-surface-2)' }}
          >
            Projeção de {month.label}: saldo de{' '}
            <strong className="tabular-nums">{money(projected)}</strong> se
            os pendentes do mês se confirmarem (
            {money(monthPending.pendingIncomeCents)} a receber ·{' '}
            {money(monthPending.pendingExpenseCents)} a pagar).
          </p>
        )}

        <p className="mt-3 text-xs" style={{ color: 'var(--gc-muted)' }}>
          {activeAccounts.length === 0
            ? 'Crie sua primeira conta para começar.'
            : `${activeAccounts.length} ${activeAccounts.length === 1 ? 'conta ativa' : 'contas ativas'} · só lançamentos pagos entram no saldo`}
        </p>
      </section>

      {activeAccounts.length === 0 ? (
        <section className="gc-card p-5 text-center">
          <p className="font-bold">Primeiro passo: crie uma conta</p>
          <p className="mt-1 text-sm" style={{ color: 'var(--gc-muted)' }}>
            Corrente, poupança, cartão ou carteira — com o saldo de hoje.
            Depois é só lançar receitas e despesas no botão +.
          </p>
          <button
            type="button"
            onClick={onManageAccounts}
            className="mt-4 rounded-2xl bg-[#a3e635] px-5 py-3 font-black text-[#0b1020]"
          >
            Criar conta
          </button>
        </section>
      ) : (
        <>
          <section className="gc-card p-5">
            <div className="flex items-center gap-2">
              <h3 className="flex-1 font-bold">Para onde foi o dinheiro</h3>
              <button
                type="button"
                onClick={onSeeReports}
                className="text-sm font-semibold text-[#8b5cf6]"
              >
                Relatórios
              </button>
            </div>
            <p className="mb-3 text-xs" style={{ color: 'var(--gc-muted)' }}>
              Despesas pagas de {month.label}, por categoria.
            </p>
            <CategoryBars
              format={money}
              items={expenseCategories.slice(0, 6)}
              emptyText="Nenhuma despesa paga neste mês ainda. Lance pelo botão + e veja aqui para onde o dinheiro foi."
            />
            {expenseCategories.length > 6 && (
              <button
                type="button"
                onClick={onSeeReports}
                className="mt-3 text-sm font-semibold text-[#8b5cf6]"
              >
                e mais {expenseCategories.length - 6} categorias nos relatórios
              </button>
            )}
          </section>

          <section className="gc-card p-5">
            <h3 className="font-bold">Evolução do mês</h3>
            <p className="mb-2 text-xs" style={{ color: 'var(--gc-muted)' }}>
              Entradas e saídas acumuladas dia a dia (só pagos).
            </p>
            <CumulativeChart data={data} month={month} format={money} />
          </section>

          {pending.length > 0 && (
            <section className="gc-card p-5">
              <h3 className="flex items-center gap-2 font-bold">
                <CalendarClock
                  aria-hidden
                  size={18}
                  className="text-[#d97706] dark:text-[#fbbf24]"
                />
                Pendentes a vencer
              </h3>
              <p className="mt-1 text-xs" style={{ color: 'var(--gc-muted)' }}>
                {money(pendingTotals.pendingExpenseCents)} a pagar ·{' '}
                {money(pendingTotals.pendingIncomeCents)} a receber — fora
                do saldo até você marcar como pago.
              </p>
              <ul
                className="mt-1 divide-y"
                style={{ borderColor: 'var(--gc-border)' }}
              >
                {pending.slice(0, 5).map((tx) => (
                  <li key={tx.id} className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onEditTransaction(tx)}
                      className="flex min-w-0 flex-1 items-center gap-3 py-3 text-left"
                      aria-label={`Editar pendente ${tx.description}`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">
                          {tx.description}
                        </span>
                        <span
                          className="block text-xs font-semibold"
                          style={{
                            color:
                              tx.date < today
                                ? '#e11d48'
                                : 'var(--gc-muted)',
                          }}
                        >
                          {tx.date < today
                            ? `venceu em ${formatDateBR(tx.date)}`
                            : tx.date === today
                              ? 'vence hoje'
                              : `vence em ${formatDateBR(tx.date)}`}
                        </span>
                      </span>
                      <span
                        className={`font-black whitespace-nowrap ${
                          tx.type === 'income'
                            ? 'text-[#65a30d] dark:text-[#a3e635]'
                            : 'text-[#e11d48] dark:text-[#fb7185]'
                        }`}
                      >
                        {hideValues
                          ? 'R$ ••••'
                          : `${tx.type === 'income' ? '+' : '−'}${formatBRL(tx.amountCents)}`}
                      </span>
                    </button>
                    {onChanged && (
                      <button
                        type="button"
                        onClick={() =>
                          void setTransactionStatus(
                            profile.id,
                            tx.id,
                            'paid',
                          ).then(onChanged)
                        }
                        aria-label={`Marcar como pago: ${tx.description}`}
                        title="Marcar como pago"
                        className="shrink-0 rounded-full bg-[#a3e635]/25 p-2.5 text-[#65a30d] dark:text-[#a3e635]"
                      >
                        <Check aria-hidden size={18} strokeWidth={3} />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {pending.length > 5 && (
                <p className="text-xs" style={{ color: 'var(--gc-muted)' }}>
                  e mais {pending.length - 5} pendentes na aba Lançamentos.
                </p>
              )}
            </section>
          )}


          {activeGoals.length > 0 && (
            <section className="gc-card p-5">
              <div className="flex items-center gap-2">
                <h3 className="flex flex-1 items-center gap-2 font-bold">
                  <Target aria-hidden size={18} className="text-[#a3e635]" />
                  Metas
                </h3>
                {onManagePlanning && (
                  <button
                    type="button"
                    onClick={onManagePlanning}
                    className="text-sm font-semibold text-[#8b5cf6]"
                  >
                    Gerenciar
                  </button>
                )}
              </div>
              <ul className="mt-2 space-y-3">
                {activeGoals.slice(0, 3).map((goal) => {
                  const progress = goalProgress(
                    goal,
                    (data.goalContributions ?? []).filter(
                      (contribution) => contribution.goalId === goal.id,
                    ),
                    today,
                  )
                  return (
                    <li key={goal.id}>
                      <div className="flex items-baseline gap-2">
                        <p className="min-w-0 flex-1 truncate font-semibold">
                          {goal.name}
                        </p>
                        <p className="text-sm whitespace-nowrap tabular-nums" style={{ color: 'var(--gc-muted)' }}>
                          {money(progress.savedCents)} / {money(goal.targetCents)} · {progress.percent}%
                        </p>
                      </div>
                      <div
                        className="mt-1 h-2.5 overflow-hidden rounded-full"
                        style={{ background: 'var(--gc-surface-2)' }}
                        role="progressbar"
                        aria-valuenow={progress.percent}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={`Progresso de ${goal.name}`}
                      >
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${progress.percent}%`,
                            background: goal.color,
                          }}
                        />
                      </div>
                    </li>
                  )
                })}
              </ul>
            </section>
          )}

          <section className="gc-card p-5">
            <div className="flex items-center gap-2">
              <h3 className="flex-1 font-bold">Minhas contas</h3>
              <button
                type="button"
                onClick={onManageAccounts}
                className="text-sm font-semibold text-[#8b5cf6]"
              >
                Gerenciar
              </button>
            </div>
            <ul
              className="mt-1 divide-y"
              style={{ borderColor: 'var(--gc-border)' }}
            >
              {activeAccounts.map((account) => {
                const balance = accountBalanceCents(account, data.transactions)
                return (
                  <li key={account.id} className="flex items-center gap-3 py-3">
                    <AccountIcon account={account} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{account.name}</p>
                      <p className="text-xs" style={{ color: 'var(--gc-muted)' }}>
                        {ACCOUNT_TYPE_LABELS[account.type]}
                      </p>
                    </div>
                    <p
                      className={`font-black whitespace-nowrap ${
                        balance > 0
                          ? 'text-[#65a30d] dark:text-[#a3e635]'
                          : balance < 0
                            ? 'text-[#e11d48] dark:text-[#fb7185]'
                            : ''
                      }`}
                    >
                      {money(balance)}
                    </p>
                  </li>
                )
              })}
            </ul>
            <button
              type="button"
              onClick={() => onNewTransaction()}
              className="mt-2 w-full rounded-2xl bg-[#a3e635] px-4 py-3.5 font-black text-[#0b1020]"
            >
              + Novo lançamento
            </button>
          </section>
        </>
      )}

      {recent.length > 0 && (
        <section className="gc-card px-4 py-2">
          <div className="flex items-center gap-2 pt-3">
            <h3 className="flex-1 font-bold">Lançamentos recentes</h3>
            <button
              type="button"
              onClick={() => onSeeTransactions()}
              className="text-sm font-semibold text-[#8b5cf6]"
            >
              Ver mês
            </button>
          </div>
          <ul className="divide-y" style={{ borderColor: 'var(--gc-border)' }}>
            {recent.map((tx) => (
              <TransactionRow
                key={tx.id}
                tx={tx}
                data={data}
                hideAmount={hideValues}
                onTap={() => onEditTransaction(tx)}
              />
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

// --------------------------------------------------------------- relatórios

const PERIOD_OPTIONS: Array<{ id: ReportPeriodKind; label: string }> = [
  { id: 'month', label: 'Mês' },
  { id: 'quarter', label: 'Trimestre' },
  { id: 'year', label: 'Ano' },
  { id: 'custom', label: 'Livre' },
]

function downloadFile(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 5_000)
}

export function ReportsScreen({
  profile,
  data,
  month,
  onShiftMonth,
  onEditTransaction,
}: {
  profile: Profile
  data: FinanceData
  month: FinancialMonth
  onShiftMonth: (delta: number) => void
  onEditTransaction: (tx: Transaction) => void
}) {
  const [period, setPeriod] = useState<ReportPeriodKind>('month')
  const [filter, setFilter] = useState<ReportFilter>(() => {
    try {
      return reportFilterFromValue(
        window.localStorage.getItem(
          `grana-clara:relatorio-recorte:${profile.id}`,
        ),
        data.categories,
        data.accounts,
      )
    } catch {
      return { kind: 'all' }
    }
  })
  function changeFilter(next: ReportFilter) {
    setFilter(next)
    try {
      window.localStorage.setItem(
        `grana-clara:relatorio-recorte:${profile.id}`,
        reportFilterToValue(next),
      )
    } catch {
      // Sem armazenamento local, vale só nesta visita.
    }
  }
  const filterLabel = reportFilterLabel(filter, data.categories, data.accounts)
  const filteredTransactions = useMemo(
    () => filterTransactions(data.transactions, filter, data.accounts),
    [data.transactions, data.accounts, filter],
  )
  const [customStart, setCustomStart] = useState(month.start)
  const [customEnd, setCustomEnd] = useState(todayISO())
  const [exportError, setExportError] = useState<string | null>(null)
  const [exported, setExported] = useState<string | null>(null)

  const range = useMemo(
    () =>
      reportRange(period, month, profile.monthStartDay, {
        start: customStart,
        end: customEnd,
      }),
    [period, month, profile.monthStartDay, customStart, customEnd],
  )
  const report = useMemo(
    () =>
      buildReportData({
        profileName: profile.name,
        range,
        transactions: data.transactions,
        categories: data.categories,
        accounts: data.accounts,
        filter,
      }),
    [profile.name, range, data, filter],
  )
  const evolution = useMemo(
    () =>
      monthlyEvolution(filteredTransactions, month, profile.monthStartDay, 6),
    [filteredTransactions, month, profile.monthStartDay],
  )
  const evolutionMax = Math.max(
    1,
    ...evolution.map((point) => Math.max(point.incomeCents, point.expenseCents)),
  )
  const { summary } = report
  const hasData = summary.count > 0

  function exportCsv() {
    setExportError(null)
    try {
      downloadFile(
        `grana-clara-relatorio-${range.start}-a-${range.endExclusive}.csv`,
        reportToCsv(report),
        'text/csv;charset=utf-8',
      )
      setExported('Planilha gerada neste aparelho. Veja na pasta de downloads.')
    } catch {
      setExportError('Não foi possível gerar a planilha. Tente de novo.')
    }
  }

  function exportPdf() {
    setExportError(null)
    const printWindow = window.open('', '_blank')
    if (!printWindow) {
      setExportError(
        'O navegador bloqueou a janela do PDF. Permita pop-ups para este site e tente de novo — ou exporte a planilha.',
      )
      return
    }
    printWindow.document.write(reportToHtml(report))
    printWindow.document.close()
    printWindow.focus()
    window.setTimeout(() => printWindow.print(), 300)
    setExported('Relatório aberto em tema claro: use “Salvar como PDF” na impressão.')
  }

  return (
    <div className="space-y-4">
      <section className="gc-card p-4">
        <h2 className="font-black">Relatórios</h2>
        <p className="mt-0.5 text-xs" style={{ color: 'var(--gc-muted)' }}>
          Para onde foi o dinheiro, por categoria, conta e período. Só
          lançamentos pagos entram nos totais.
        </p>
        <div
          className="mt-3 grid grid-cols-4 gap-1.5"
          role="radiogroup"
          aria-label="Período do relatório"
        >
          {PERIOD_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={period === option.id}
              onClick={() => setPeriod(option.id)}
              className="rounded-xl border px-0.5 py-2.5 text-xs font-bold whitespace-nowrap"
              style={{
                borderColor:
                  period === option.id ? '#8b5cf6' : 'var(--gc-border)',
                background:
                  period === option.id
                    ? 'rgb(139 92 246 / 0.15)'
                    : 'transparent',
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
        {period === 'custom' ? (
          <div className="mt-3 grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-sm font-medium">De</span>
              <input
                className="gc-input"
                type="date"
                value={customStart}
                onChange={(event) => setCustomStart(event.target.value)}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Até</span>
              <input
                className="gc-input"
                type="date"
                value={customEnd}
                onChange={(event) => setCustomEnd(event.target.value)}
              />
            </label>
          </div>
        ) : (
          <div className="mt-3">
            <MonthNav month={month} onShiftMonth={onShiftMonth} />
          </div>
        )}
        <p
          className="mt-2 text-center text-xs font-semibold"
          style={{ color: 'var(--gc-muted)' }}
        >
          Período: {range.label}
        </p>
        <label className="mt-4 block">
          <span className="mb-1 block text-sm font-bold">
            O que você quer ver?
          </span>
          <select
            className="gc-input"
            aria-label="Recorte do relatório"
            value={reportFilterToValue(filter)}
            onChange={(event) =>
              changeFilter(
                reportFilterFromValue(
                  event.target.value,
                  data.categories,
                  data.accounts,
                ),
              )
            }
          >
            <option value="all">Todos (visão geral)</option>
            <option value="card">Gastos com cartão</option>
            <option value="expense">Só saídas</option>
            <option value="income">Só entradas</option>
            <option value="pix">Pix e transferências</option>
            <option value="pending">Pendentes</option>
            <optgroup label="Por categoria">
              {data.categories
                .filter((category) => !category.archived)
                .map((category) => (
                  <option key={category.id} value={`category:${category.id}`}>
                    {category.name}
                  </option>
                ))}
            </optgroup>
            <optgroup label="Por conta">
              {data.accounts.map((account) => (
                <option key={account.id} value={`account:${account.id}`}>
                  {accountDisplayName(account)}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-[#8b5cf6]/15 px-3 py-1 text-xs font-black text-[#8b5cf6]">
            Recorte: {filterLabel}
          </span>
          {filter.kind !== 'all' && (
            <button
              type="button"
              onClick={() => changeFilter({ kind: 'all' })}
              className="text-xs font-bold text-[#8b5cf6]"
            >
              Voltar ao padrão (Todos)
            </button>
          )}
        </div>
      </section>

      {!hasData ? (
        <section className="gc-card p-6 text-center">
          <p className="font-bold">Nada neste recorte e período</p>
          <p className="mt-1 text-sm" style={{ color: 'var(--gc-muted)' }}>
            Recorte “{filterLabel}” em {range.label}: nenhum lançamento.
            Escolha outro recorte ou período, ou lance pelo botão + — o
            relatório se monta sozinho com os seus dados.
          </p>
          {filter.kind !== 'all' && (
            <button
              type="button"
              onClick={() => changeFilter({ kind: 'all' })}
              className="mt-3 rounded-2xl bg-[#a3e635] px-5 py-3 font-black text-[#0b1020]"
            >
              Ver todos
            </button>
          )}
        </section>
      ) : (
        <>
          <section className="gc-card p-5">
            <MoneyTotals
              incomeCents={summary.incomeCents}
              expenseCents={summary.expenseCents}
              resultCents={summary.resultCents}
              resultLabel={
                period === 'month'
                  ? 'Resultado do mês'
                  : 'Resultado do período'
              }
            />
            <p
              className="mt-3 text-center text-sm"
              style={{ color: 'var(--gc-muted)' }}
            >
              Média de{' '}
              <strong style={{ color: 'var(--gc-text)' }}>
                {formatBRL(summary.dailyAverageExpenseCents)} por dia
              </strong>{' '}
              em despesas ({summary.daysCounted}{' '}
              {summary.daysCounted === 1 ? 'dia contado' : 'dias contados'})
            </p>
            {(summary.pendingIncomeCents > 0 ||
              summary.pendingExpenseCents > 0) && (
              <p className="mt-1 text-center text-xs font-semibold text-[#d97706] dark:text-[#fbbf24]">
                Pendente fora dos totais: {formatBRL(summary.pendingIncomeCents)}{' '}
                a receber · {formatBRL(summary.pendingExpenseCents)} a pagar
              </p>
            )}
          </section>

          <section className="gc-card p-5">
            <h3 className="mb-3 font-bold">Despesas por categoria</h3>
            <CategoryBars
              items={report.expenseCategories}
              emptyText="Sem despesas pagas neste período."
            />
          </section>

          <section className="gc-card p-5">
            <h3 className="mb-3 font-bold">Receitas por categoria</h3>
            <CategoryBars
              items={report.incomeCategories}
              emptyText="Sem receitas pagas neste período."
            />
          </section>

          <section className="gc-card p-5">
            <h3 className="font-bold">Por conta</h3>
            <p className="mb-2 text-xs" style={{ color: 'var(--gc-muted)' }}>
              Movimento pago no período. Transferência entre contas aparece
              separada, sem distorcer o resultado.
            </p>
            {report.accounts.length === 0 ? (
              <p className="text-sm" style={{ color: 'var(--gc-muted)' }}>
                Sem movimento pago neste período.
              </p>
            ) : (
              <ul
                className="divide-y"
                style={{ borderColor: 'var(--gc-border)' }}
              >
                {report.accounts.map((item) => (
                  <li key={item.accountId} className="py-3">
                    <div className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className="h-3 w-3 shrink-0 rounded-full"
                        style={{ background: item.color }}
                      />
                      <p className="min-w-0 flex-1 truncate font-bold">
                        {item.name}
                      </p>
                      <p
                        className={`font-black whitespace-nowrap ${
                          item.resultCents > 0
                            ? 'text-[#65a30d] dark:text-[#a3e635]'
                            : item.resultCents < 0
                              ? 'text-[#e11d48] dark:text-[#fb7185]'
                              : ''
                        }`}
                      >
                        {formatBRL(item.resultCents)}
                      </p>
                    </div>
                    <p
                      className="mt-0.5 pl-5 text-xs"
                      style={{ color: 'var(--gc-muted)' }}
                    >
                      Entradas {formatBRL(item.incomeCents)} · Saídas{' '}
                      {formatBRL(item.expenseCents)}
                      {item.transferInCents > 0 || item.transferOutCents > 0
                        ? ` · Transferências +${formatBRL(item.transferInCents)} / −${formatBRL(item.transferOutCents)}`
                        : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="gc-card p-5">
            <h3 className="font-bold">Entradas × saídas — últimos 6 meses{filter.kind !== 'all' ? ` (${filterLabel})` : ''}</h3>
            <p className="mb-3 text-xs" style={{ color: 'var(--gc-muted)' }}>
              Meses financeiros até {month.label}, só pagos.
            </p>
            <div className="space-y-2.5">
              {evolution.map((point) => (
                <div key={point.label}>
                  <p className="text-xs font-bold">{point.label}</p>
                  <div className="mt-1 space-y-1">
                    <div
                      className="h-2.5 rounded-full bg-[#a3e635]"
                      style={{
                        width: `${Math.max(point.incomeCents > 0 ? 3 : 0, (point.incomeCents / evolutionMax) * 100)}%`,
                      }}
                      role="img"
                      aria-label={`Entradas de ${point.label}: ${formatBRL(point.incomeCents)}`}
                    />
                    <div
                      className="h-2.5 rounded-full bg-[#fb7185]"
                      style={{
                        width: `${Math.max(point.expenseCents > 0 ? 3 : 0, (point.expenseCents / evolutionMax) * 100)}%`,
                      }}
                      role="img"
                      aria-label={`Saídas de ${point.label}: ${formatBRL(point.expenseCents)}`}
                    />
                  </div>
                  <p className="mt-0.5 text-[11px]" style={{ color: 'var(--gc-muted)' }}>
                    +{formatBRL(point.incomeCents)} · −
                    {formatBRL(point.expenseCents)} · resultado{' '}
                    {formatBRL(point.resultCents)}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <section className="gc-card px-4 py-2">
            <h3 className="pt-3 font-bold">Maiores despesas do período</h3>
            {report.largest.length === 0 ? (
              <p
                className="py-3 text-sm"
                style={{ color: 'var(--gc-muted)' }}
              >
                Sem despesas pagas neste período.
              </p>
            ) : (
              <ul
                className="divide-y"
                style={{ borderColor: 'var(--gc-border)' }}
              >
                {largestExpenses(report.transactions).map((tx) => (
                  <TransactionRow
                    key={tx.id}
                    tx={tx}
                    data={data}
                    onTap={() => onEditTransaction(tx)}
                  />
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      <section className="gc-card p-5">
        <h3 className="flex items-center gap-2 font-bold">
          <Download aria-hidden size={18} className="text-[#8b5cf6]" />
          Exportar relatório
        </h3>
        <p className="mt-1 text-sm" style={{ color: 'var(--gc-muted)' }}>
          Gerado neste aparelho, com os dados do perfil {profile.name}, no
          recorte “{filterLabel}” e no período escolhido. Nada é enviado
          para servidor.
        </p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={exportPdf}
            className="flex items-center justify-center gap-2 rounded-2xl bg-[#8b5cf6] px-3 py-3.5 font-bold text-white"
          >
            <FileText aria-hidden size={18} /> PDF
          </button>
          <button
            type="button"
            onClick={exportCsv}
            className="flex items-center justify-center gap-2 rounded-2xl bg-[#a3e635] px-3 py-3.5 font-black text-[#0b1020]"
          >
            <FileSpreadsheet aria-hidden size={18} /> Planilha (CSV)
          </button>
        </div>
        {exportError && (
          <p role="alert" className="mt-3 text-sm font-semibold text-[#fb7185]">
            {exportError}
          </p>
        )}
        {exported && !exportError && (
          <p className="mt-3 text-sm font-semibold text-[#65a30d] dark:text-[#a3e635]">
            {exported}
          </p>
        )}
      </section>
    </div>
  )
}

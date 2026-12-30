import { useMemo, useState } from 'react'
import {
  Archive,
  ArchiveRestore,
  ArrowDownCircle,
  ArrowLeftRight,
  ArrowUpCircle,
  ChevronLeft,
  ChevronRight,
  Circle,
  CreditCard,
  Landmark,
  Pencil,
  PiggyBank,
  Plus,
  Check,
  Search,
  Smartphone,
  Trash2,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react'
import {
  ACCOUNT_COLORS,
  ACCOUNT_TYPE_LABELS,
  accountBalanceCents,
  accountDisplayName,
  centsToInput,
  formatDateBR,
  parseMoneyToCents,
  periodTotals,
  todayISO,
  type Account,
  type AccountType,
  type FinancialMonth,
  type Transaction,
  type TransactionStatus,
  type TransactionType,
} from './domain/finance'
import { formatBRL, type Category, type Profile } from './domain/profile'
import { MoneyInput, MoneyTotals } from './money-ui'
import {
  createAccount,
  createCategory,
  createTransaction,
  deleteTransaction,
  setAccountArchived,
  setLastAccountId,
  updateAccount,
  updateCategory,
  updateTransaction,
  type AccountInput,
} from './application/finance'
import {
  createInstallments,
  createRecurrence,
  deleteSeriesTransaction,
  setTransactionStatus,
  updateSeriesTransaction,
  type SeriesScope,
} from './application/planning'
import {
  FREQUENCY_LABELS,
  splitInstallments,
  type RecurrenceFrequency,
} from './domain/planning'

export interface FinanceData {
  accounts: Account[]
  transactions: Transaction[]
  categories: Category[]
  recurrences?: import('./domain/planning').Recurrence[]
  goals?: import('./domain/planning').Goal[]
  goalContributions?: import('./domain/planning').GoalContribution[]
}

const ACCOUNT_ICONS: Record<string, typeof Wallet> = {
  landmark: Landmark,
  'piggy-bank': PiggyBank,
  'credit-card': CreditCard,
  wallet: Wallet,
  'trending-up': TrendingUp,
  smartphone: Smartphone,
  circle: Circle,
}

export function AccountIcon({
  account,
  size = 40,
}: {
  account: Pick<Account, 'icon' | 'color'>
  size?: number
}) {
  const Icon = ACCOUNT_ICONS[account.icon] ?? Circle
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-2xl"
      style={{
        width: size,
        height: size,
        background: `${account.color}2e`,
        color: account.color,
      }}
    >
      <Icon size={size * 0.55} />
    </span>
  )
}

export function moneyClass(cents: number): string {
  if (cents > 0) return 'text-[#65a30d] dark:text-[#a3e635]'
  if (cents < 0) return 'text-[#e11d48] dark:text-[#fb7185]'
  return ''
}

/** Folha em tela cheia no celular, com rodapé fixo: salvar e erro sempre visíveis. */
export function Sheet({
  title,
  onClose,
  children,
  footer,
}: {
  title: string
  onClose: () => void
  children: React.ReactNode
  footer: React.ReactNode
}) {
  return (
    <div
      className="fixed inset-0 z-30 flex justify-center"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      style={{ background: 'rgb(5 8 20 / 0.55)' }}
    >
      <div
        className="flex h-full w-full max-w-md flex-col"
        style={{ background: 'var(--gc-bg)' }}
      >
        <header
          className="flex items-center gap-2 border-b px-5 py-4"
          style={{ borderColor: 'var(--gc-border)' }}
        >
          <h2 className="flex-1 text-lg font-black">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="rounded-full p-2"
            style={{ background: 'var(--gc-surface-2)' }}
          >
            <X aria-hidden size={20} />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        <footer
          className="border-t px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]"
          style={{
            borderColor: 'var(--gc-border)',
            background: 'var(--gc-surface)',
          }}
        >
          {footer}
        </footer>
      </div>
    </div>
  )
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium">{label}</span>
      {children}
      {hint && (
        <span
          className="mt-1 block text-xs"
          style={{ color: 'var(--gc-muted)' }}
        >
          {hint}
        </span>
      )}
    </label>
  )
}

function ColorPicker({
  value,
  onChange,
  label,
}: {
  value: string
  onChange: (color: string) => void
  label: string
}) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
      {ACCOUNT_COLORS.map((option) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={value === option}
          aria-label={`Cor ${option}`}
          onClick={() => onChange(option)}
          className="h-9 w-9 rounded-full border-2"
          style={{
            background: option,
            borderColor: value === option ? 'var(--gc-text)' : 'transparent',
          }}
        />
      ))}
    </div>
  )
}

// ------------------------------------------------------------------ contas

export function AccountFormSheet({
  profile,
  initial,
  onClose,
  onSaved,
}: {
  profile: Profile
  initial?: Account
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const [name, setName] = useState(initial?.name ?? '')
  const [type, setType] = useState<AccountType>(initial?.type ?? 'checking')
  const [institution, setInstitution] = useState(initial?.institution ?? '')
  const [color, setColor] = useState(initial?.color ?? ACCOUNT_COLORS[0])
  const [icon, setIcon] = useState(initial?.icon ?? 'landmark')
  const [initialBalance, setInitialBalance] = useState(
    initial ? centsToInput(initial.initialBalanceCents) : '0,00',
  )
  const [initialDate, setInitialDate] = useState(
    initial?.initialBalanceDate ?? todayISO(),
  )
  const [closingDay, setClosingDay] = useState(
    initial?.closingDay ? String(initial.closingDay) : '',
  )
  const [dueDay, setDueDay] = useState(
    initial?.dueDay ? String(initial.dueDay) : '',
  )
  const [limit, setLimit] = useState(
    initial?.creditLimitCents !== undefined
      ? centsToInput(initial.creditLimitCents)
      : '',
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const balanceIsNegative = initialBalance.trim().startsWith('-')

  function toggleBalanceSign() {
    // O teclado decimal do celular não tem tecla de menos; o botão ±
    // alterna o sinal para saldo negativo (cheque especial, fatura).
    setInitialBalance((current) => {
      const value = current.trim()
      if (value.startsWith('-')) return value.slice(1) || '0,00'
      return `-${value || '0,00'}`
    })
  }

  async function submit() {
    const balanceCents = parseMoneyToCents(initialBalance)
    if (balanceCents === null) {
      setError('Informe o saldo inicial, ex.: 1.000,00 (pode ser negativo).')
      return
    }
    const limitCents = limit.trim() ? parseMoneyToCents(limit) : undefined
    if (limit.trim() && (limitCents == null || limitCents < 0)) {
      setError('Limite do cartão inválido.')
      return
    }
    const input: AccountInput = {
      name,
      type,
      institution,
      color,
      icon,
      initialBalanceCents: balanceCents,
      initialBalanceDate: initialDate,
      closingDay: closingDay ? Number(closingDay) : undefined,
      dueDay: dueDay ? Number(dueDay) : undefined,
      creditLimitCents: limitCents ?? undefined,
    }
    setSaving(true)
    setError(null)
    try {
      if (initial) await updateAccount(profile.id, initial.id, input)
      else await createAccount(profile.id, input)
      await onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar.')
      setSaving(false)
    }
  }

  return (
    <Sheet
      title={initial ? 'Editar conta' : 'Nova conta'}
      onClose={onClose}
      footer={
        <div className="space-y-2">
          {error && (
            <p role="alert" className="text-sm font-semibold text-[#fb7185]">
              {error}
            </p>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={() => void submit()}
            className="w-full rounded-2xl bg-[#8b5cf6] px-4 py-3.5 font-bold text-white disabled:opacity-60"
          >
            {saving ? 'Salvando…' : initial ? 'Salvar conta' : 'Criar conta'}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <AccountIcon account={{ icon, color }} size={52} />
          <ColorPicker value={color} onChange={setColor} label="Cor da conta" />
        </div>
        <Field
          label="Nome da conta"
          hint="Conta e cartão do mesmo banco podem ter o mesmo nome — o tipo diferencia os dois nas listas."
        >
          <input
            className="gc-input"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Ex.: Banco Exemplo"
            maxLength={50}
            autoComplete="off"
          />
        </Field>
        <Field label="Tipo">
          <select
            className="gc-input"
            value={type}
            onChange={(event) => {
              const next = event.target.value as AccountType
              setType(next)
              setIcon(
                next === 'credit_card'
                  ? 'credit-card'
                  : next === 'savings'
                    ? 'piggy-bank'
                    : next === 'cash'
                      ? 'wallet'
                      : next === 'investment'
                        ? 'trending-up'
                        : 'landmark',
              )
            }}
          >
            {(Object.keys(ACCOUNT_TYPE_LABELS) as AccountType[]).map(
              (option) => (
                <option key={option} value={option}>
                  {ACCOUNT_TYPE_LABELS[option]}
                </option>
              ),
            )}
          </select>
        </Field>
        <Field label="Instituição (opcional)">
          <input
            className="gc-input"
            value={institution}
            onChange={(event) => setInstitution(event.target.value)}
            placeholder="Ex.: nome do banco ou cooperativa"
            maxLength={50}
            autoComplete="off"
          />
        </Field>
        <Field
          label="Ícone"
          hint="Escolha o desenho que aparece na lista de contas."
        >
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Ícone da conta">
            {Object.entries(ACCOUNT_ICONS).map(([key, Icon]) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={icon === key}
                aria-label={`Ícone ${key}`}
                onClick={() => setIcon(key)}
                className="rounded-2xl border p-3"
                style={{
                  borderColor: icon === key ? '#8b5cf6' : 'var(--gc-border)',
                  background:
                    icon === key ? 'rgb(139 92 246 / 0.15)' : 'transparent',
                }}
              >
                <Icon aria-hidden size={22} />
              </button>
            ))}
          </div>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field
            label="Saldo inicial (R$)"
            hint="Negativo? Toque no ± (cheque especial, fatura)."
          >
            <span className="flex gap-2">
              <button
                type="button"
                onClick={toggleBalanceSign}
                aria-label="Alternar sinal do saldo inicial"
                aria-pressed={balanceIsNegative}
                title="Saldo negativo"
                className="shrink-0 rounded-[0.9rem] border px-3 text-lg font-black"
                style={{
                  borderColor: balanceIsNegative
                    ? '#e11d48'
                    : 'var(--gc-border)',
                  background: balanceIsNegative
                    ? 'rgb(225 29 72 / 0.15)'
                    : 'var(--gc-surface-2)',
                  color: balanceIsNegative ? '#fb7185' : 'inherit',
                }}
              >
                ±
              </button>
              <MoneyInput
                className="gc-input min-w-0 flex-1"
                style={{ paddingInline: '0.6rem' }}
                value={initialBalance}
                onChange={setInitialBalance}
                ariaLabel="Saldo inicial em reais, pode ser negativo"
                allowNegative
              />
            </span>
          </Field>
          <Field label="Data do saldo">
            <input
              className="gc-input"
              type="date"
              value={initialDate}
              onChange={(event) => setInitialDate(event.target.value)}
            />
          </Field>
        </div>
        <p className="text-xs" style={{ color: 'var(--gc-muted)' }}>
          O saldo atual é calculado a partir daqui, somando os lançamentos
          pagos. No cartão, saldo negativo é a fatura em aberto.
        </p>
        {type === 'credit_card' && (
          <div className="grid grid-cols-3 gap-3">
            <Field label="Fecha dia">
              <input
                className="gc-input"
                type="number"
                min={1}
                max={31}
                value={closingDay}
                onChange={(event) => setClosingDay(event.target.value)}
                placeholder="20"
              />
            </Field>
            <Field label="Vence dia">
              <input
                className="gc-input"
                type="number"
                min={1}
                max={31}
                value={dueDay}
                onChange={(event) => setDueDay(event.target.value)}
                placeholder="27"
              />
            </Field>
            <Field label="Limite (R$)">
              <MoneyInput
                value={limit}
                onChange={setLimit}
                placeholder="3.000,00"
                ariaLabel="Limite do cartão em reais"
              />
            </Field>
          </div>
        )}
      </div>
    </Sheet>
  )
}

export function AccountsSection({
  profile,
  data,
  onChanged,
  onNewTransaction,
}: {
  profile: Profile
  data: FinanceData
  onChanged: () => Promise<void>
  onNewTransaction: () => void
}) {
  const [editing, setEditing] = useState<Account | 'new' | null>(null)
  const active = data.accounts.filter((account) => !account.archived)
  const archived = data.accounts.filter((account) => account.archived)

  function accountRow(account: Account) {
    const balance = accountBalanceCents(account, data.transactions)
    return (
      <li
        key={account.id}
        className="flex items-center gap-3 py-3"
        style={{ opacity: account.archived ? 0.55 : 1 }}
      >
        <AccountIcon account={account} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold">{account.name}</p>
          <p className="text-xs" style={{ color: 'var(--gc-muted)' }}>
            {ACCOUNT_TYPE_LABELS[account.type]}
            {account.institution ? ` · ${account.institution}` : ''}
            {account.type === 'credit_card' && account.dueDay
              ? ` · vence dia ${account.dueDay}`
              : ''}
            {account.archived ? ' · arquivada' : ''}
          </p>
          {account.type === 'credit_card' &&
            account.creditLimitCents !== undefined &&
            account.creditLimitCents > 0 && (
              <p className="text-xs" style={{ color: 'var(--gc-muted)' }}>
                Limite usado: {formatBRL(Math.max(0, -balance))} de{' '}
                {formatBRL(account.creditLimitCents)}
              </p>
            )}
        </div>
        <p className={`font-black whitespace-nowrap ${moneyClass(balance)}`}>
          {formatBRL(balance)}
        </p>
        <button
          type="button"
          aria-label={`Editar ${accountDisplayName(account)}`}
          onClick={() => setEditing(account)}
          className="rounded-full p-2"
          style={{ background: 'var(--gc-surface-2)' }}
        >
          <Pencil aria-hidden size={16} />
        </button>
        <button
          type="button"
          aria-label={
            account.archived
              ? `Reativar ${accountDisplayName(account)}`
              : `Arquivar ${accountDisplayName(account)}`
          }
          onClick={() =>
            void setAccountArchived(
              profile.id,
              account.id,
              !account.archived,
            ).then(onChanged)
          }
          className="rounded-full p-2"
          style={{ background: 'var(--gc-surface-2)' }}
        >
          {account.archived ? (
            <ArchiveRestore aria-hidden size={16} />
          ) : (
            <Archive aria-hidden size={16} />
          )}
        </button>
      </li>
    )
  }

  return (
    <section className="gc-card p-5">
      <div className="flex items-center gap-2">
        <h3 className="flex-1 font-bold">Contas</h3>
        <button
          type="button"
          onClick={() => setEditing('new')}
          className="flex items-center gap-1 rounded-full bg-[#8b5cf6] px-3 py-1.5 text-sm font-bold text-white"
        >
          <Plus aria-hidden size={16} /> Nova conta
        </button>
      </div>
      {data.accounts.length === 0 ? (
        <div className="py-4 text-center">
          <p className="text-sm" style={{ color: 'var(--gc-muted)' }}>
            Nenhuma conta ainda. Crie a primeira para começar a lançar —
            pode ser a corrente, o cartão ou a carteira.
          </p>
          <button
            type="button"
            onClick={() => setEditing('new')}
            className="mt-3 rounded-2xl bg-[#a3e635] px-5 py-3 font-black text-[#0b1020]"
          >
            Criar minha primeira conta
          </button>
        </div>
      ) : (
        <>
          <ul className="divide-y" style={{ borderColor: 'var(--gc-border)' }}>
            {active.map(accountRow)}
          </ul>
          {archived.length > 0 && (
            <>
              <p
                className="mt-3 text-xs font-bold tracking-wide uppercase"
                style={{ color: 'var(--gc-muted)' }}
              >
                Arquivadas
              </p>
              <ul>{archived.map(accountRow)}</ul>
            </>
          )}
          {active.length > 0 && (
            <button
              type="button"
              onClick={onNewTransaction}
              className="mt-3 w-full rounded-2xl border px-4 py-3 font-semibold"
              style={{ borderColor: 'var(--gc-border)' }}
            >
              + Lançar receita ou despesa
            </button>
          )}
        </>
      )}
      {editing && (
        <AccountFormSheet
          profile={profile}
          initial={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={onChanged}
        />
      )}
    </section>
  )
}

// -------------------------------------------------------------- categorias

export function CategoriesSection({
  profile,
  data,
  onChanged,
}: {
  profile: Profile
  data: FinanceData
  onChanged: () => Promise<void>
}) {
  const [editing, setEditing] = useState<Category | 'new' | null>(null)
  const [name, setName] = useState('')
  const [kind, setKind] = useState<Category['kind']>('expense')
  const [color, setColor] = useState<string>(ACCOUNT_COLORS[1])
  const [error, setError] = useState<string | null>(null)

  function open(target: Category | 'new') {
    setEditing(target)
    setError(null)
    if (target === 'new') {
      setName('')
      setKind('expense')
      setColor(ACCOUNT_COLORS[1])
    } else {
      setName(target.name)
      setKind(target.kind)
      setColor(target.color)
    }
  }

  async function save() {
    try {
      if (editing === 'new') {
        await createCategory(profile.id, { name, kind, color })
      } else if (editing) {
        await updateCategory(profile.id, editing.id, { name, kind, color })
      }
      setEditing(null)
      await onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar.')
    }
  }

  const visible = data.categories.filter((category) => !category.archived)

  return (
    <section className="gc-card p-5">
      <div className="flex items-center gap-2">
        <h3 className="flex-1 font-bold">Categorias</h3>
        <button
          type="button"
          onClick={() => open('new')}
          className="flex items-center gap-1 rounded-full bg-[#8b5cf6] px-3 py-1.5 text-sm font-bold text-white"
        >
          <Plus aria-hidden size={16} /> Nova
        </button>
      </div>
      <p className="mt-1 text-sm" style={{ color: 'var(--gc-muted)' }}>
        {visible.length} categorias neste perfil. Toque para editar.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {visible.map((category) => (
          <button
            key={category.id}
            type="button"
            onClick={() => open(category)}
            className="rounded-full px-3 py-1.5 text-xs font-semibold"
            style={{ background: `${category.color}33` }}
          >
            {category.kind === 'income' ? '↑ ' : '↓ '}
            {category.name}
          </button>
        ))}
      </div>
      {editing && (
        <Sheet
          title={editing === 'new' ? 'Nova categoria' : 'Editar categoria'}
          onClose={() => setEditing(null)}
          footer={
            <div className="space-y-2">
              {error && (
                <p role="alert" className="text-sm font-semibold text-[#fb7185]">
                  {error}
                </p>
              )}
              <button
                type="button"
                onClick={() => void save()}
                className="w-full rounded-2xl bg-[#8b5cf6] px-4 py-3.5 font-bold text-white"
              >
                Salvar categoria
              </button>
              {editing !== 'new' && (
                <button
                  type="button"
                  onClick={() =>
                    void updateCategory(profile.id, editing.id, {
                      name,
                      kind,
                      color,
                      archived: !editing.archived,
                    }).then(async () => {
                      setEditing(null)
                      await onChanged()
                    })
                  }
                  className="w-full rounded-2xl border px-4 py-3 font-semibold"
                  style={{ borderColor: 'var(--gc-border)' }}
                >
                  {editing.archived ? 'Reativar categoria' : 'Arquivar categoria'}
                </button>
              )}
            </div>
          }
        >
          <div className="space-y-4">
            <Field label="Nome">
              <input
                className="gc-input"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Ex.: Pets"
                maxLength={40}
                autoComplete="off"
              />
            </Field>
            <Field label="Tipo">
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo da categoria">
                {(
                  [
                    { id: 'expense', label: 'Despesa' },
                    { id: 'income', label: 'Receita' },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={kind === option.id}
                  aria-label={option.label}
                    onClick={() => setKind(option.id)}
                    className="rounded-2xl border px-3 py-3 font-semibold"
                    style={{
                      borderColor:
                        kind === option.id ? '#8b5cf6' : 'var(--gc-border)',
                      background:
                        kind === option.id
                          ? 'rgb(139 92 246 / 0.15)'
                          : 'transparent',
                    }}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Cor">
              <ColorPicker value={color} onChange={setColor} label="Cor da categoria" />
            </Field>
          </div>
        </Sheet>
      )}
    </section>
  )
}

// ------------------------------------------------------------- lançamentos

const TYPE_OPTIONS: Array<{
  id: TransactionType
  label: string
  icon: typeof ArrowDownCircle
}> = [
  { id: 'expense', label: 'Despesa', icon: ArrowDownCircle },
  { id: 'income', label: 'Receita', icon: ArrowUpCircle },
  { id: 'transfer', label: 'Transferência', icon: ArrowLeftRight },
]

export function TransactionFormSheet({
  profile,
  data,
  initial,
  defaultAccountId,
  defaultType,
  onClose,
  onSaved,
}: {
  profile: Profile
  data: FinanceData
  initial?: Transaction
  defaultAccountId?: string
  /** Tipo já escolhido ao abrir lançamento novo (ações rápidas do Início). */
  defaultType?: TransactionType
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const activeAccounts = data.accounts.filter((account) => !account.archived)
  const [type, setType] = useState<TransactionType>(
    initial?.type ?? defaultType ?? 'expense',
  )
  const [amount, setAmount] = useState(
    initial ? centsToInput(initial.amountCents) : '',
  )
  const [date, setDate] = useState(initial?.date ?? todayISO())
  const [accountId, setAccountId] = useState(
    initial?.accountId ?? defaultAccountId ?? activeAccounts[0]?.id ?? '',
  )
  const [destinationId, setDestinationId] = useState(
    initial?.destinationAccountId ?? '',
  )
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [observation, setObservation] = useState(initial?.observation ?? '')
  const [tags, setTags] = useState(initial?.tags.join(', ') ?? '')
  const [status, setStatus] = useState<TransactionStatus>(
    initial?.status ?? 'paid',
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [creatingCategory, setCreatingCategory] = useState(false)
  const [newCategoryName, setNewCategoryName] = useState('')
  // Etapa 5: parcelar / repetir (só lançamento novo, receita ou despesa)
  const [plan, setPlan] = useState<'none' | 'installments' | 'recurring'>(
    'none',
  )
  const [installmentCount, setInstallmentCount] = useState('2')
  const [amountMode, setAmountMode] = useState<'total' | 'perInstallment'>(
    'total',
  )
  const [frequency, setFrequency] = useState<RecurrenceFrequency>('monthly')
  const [recurrenceEnd, setRecurrenceEnd] = useState('')
  // Etapa 5: escopo ao editar/excluir parcela ou ocorrência de recorrência
  const isSeries = Boolean(initial?.seriesId || initial?.recurrenceId)
  const [scope, setScope] = useState<SeriesScope>('one')

  const categories = data.categories.filter(
    (category) =>
      !category.archived &&
      category.kind === (type === 'income' ? 'income' : 'expense'),
  )

  async function submit() {
    const amountCents = parseMoneyToCents(amount)
    if (amountCents === null || amountCents <= 0) {
      setError('Informe um valor maior que zero, ex.: 45,90.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const input = {
        type,
        amountCents,
        date,
        accountId,
        destinationAccountId:
          type === 'transfer' ? destinationId || undefined : undefined,
        categoryId: type === 'transfer' ? undefined : categoryId || undefined,
        description,
        observation,
        tags,
        status,
      }
      if (initial && isSeries) {
        await updateSeriesTransaction(profile.id, initial.id, input, scope)
      } else if (initial) {
        await updateTransaction(profile.id, initial.id, input)
      } else if (plan === 'installments' && type !== 'transfer') {
        await createInstallments(profile.id, {
          type,
          amountCents,
          amountMode,
          count: Number(installmentCount) || 0,
          firstDate: date,
          accountId,
          categoryId,
          description,
          observation,
          tags,
          firstStatus: status,
        })
      } else if (plan === 'recurring' && type !== 'transfer') {
        await createRecurrence(profile.id, {
          type,
          amountCents,
          accountId,
          categoryId,
          description,
          observation,
          tags,
          frequency,
          startDate: date,
          endDate: recurrenceEnd || undefined,
          firstStatus: status,
        })
      } else {
        await createTransaction(profile.id, input)
      }
      setLastAccountId(profile.id, accountId)
      await onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar.')
      setSaving(false)
    }
  }

  async function remove() {
    if (!initial) return
    try {
      if (isSeries) {
        await deleteSeriesTransaction(profile.id, initial.id, scope)
      } else {
        await deleteTransaction(profile.id, initial.id)
      }
      await onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível excluir.')
      setConfirmingDelete(false)
    }
  }

  async function addCategory() {
    try {
      const created = await createCategory(profile.id, {
        name: newCategoryName,
        kind: type === 'income' ? 'income' : 'expense',
        color: ACCOUNT_COLORS[1],
      })
      await onSaved()
      setCategoryId(created.id)
      setCreatingCategory(false)
      setNewCategoryName('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível criar.')
    }
  }

  return (
    <Sheet
      title={initial ? 'Editar lançamento' : 'Novo lançamento'}
      onClose={onClose}
      footer={
        <div className="space-y-2">
          {error && (
            <p role="alert" className="text-sm font-semibold text-[#fb7185]">
              {error}
            </p>
          )}
          {confirmingDelete ? (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmingDelete(false)}
                className="flex-1 rounded-2xl border px-4 py-3.5 font-semibold"
                style={{ borderColor: 'var(--gc-border)' }}
              >
                Manter
              </button>
              <button
                type="button"
                onClick={() => void remove()}
                className="flex-1 rounded-2xl bg-[#e11d48] px-4 py-3.5 font-bold text-white"
              >
                Excluir mesmo
              </button>
            </div>
          ) : (
            <div className="flex gap-2">
              {initial && (
                <button
                  type="button"
                  aria-label="Excluir lançamento"
                  onClick={() => setConfirmingDelete(true)}
                  className="rounded-2xl border px-4 py-3.5 text-[#fb7185]"
                  style={{ borderColor: 'var(--gc-border)' }}
                >
                  <Trash2 aria-hidden size={20} />
                </button>
              )}
              <button
                type="button"
                disabled={saving}
                onClick={() => void submit()}
                className="flex-1 rounded-2xl bg-[#a3e635] px-4 py-3.5 font-black text-[#0b1020] disabled:opacity-60"
              >
                {saving
                  ? 'Salvando…'
                  : initial
                    ? 'Salvar alterações'
                    : plan === 'installments'
                      ? `Salvar ${installmentCount || ''} parcelas`
                      : plan === 'recurring'
                        ? 'Salvar recorrência'
                        : 'Salvar lançamento'}
              </button>
            </div>
          )}
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Tipo do lançamento">
          {TYPE_OPTIONS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={type === id}
              onClick={() => {
                setType(id)
                setCategoryId('')
              }}
              className="flex flex-col items-center gap-1 rounded-2xl border px-1 py-3 text-[13px] font-bold"
              style={{
                borderColor: type === id ? '#8b5cf6' : 'var(--gc-border)',
                background:
                  type === id ? 'rgb(139 92 246 / 0.15)' : 'transparent',
              }}
            >
              <Icon aria-hidden size={22} />
              {label}
            </button>
          ))}
        </div>


        {initial && isSeries && (
          <Field
            label={
              initial.seriesId
                ? `Parcela ${initial.installmentNumber} de ${initial.installmentTotal} — aplicar edição/exclusão a:`
                : 'Lançamento de recorrência — aplicar edição/exclusão a:'
            }
            hint="Data e situação só mudam neste lançamento; valor, categoria e conta seguem o escopo escolhido."
          >
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Escopo da série">
              {(
                [
                  { id: 'one', label: 'Só esta' },
                  { id: 'fromHere', label: 'Esta e as próximas' },
                  { id: 'all', label: 'Todas' },
                ] as const
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={scope === option.id}
                  aria-label={option.label}
                  onClick={() => setScope(option.id)}
                  className="rounded-2xl border px-2 py-3 text-[13px] font-bold"
                  style={{
                    borderColor:
                      scope === option.id ? '#8b5cf6' : 'var(--gc-border)',
                    background:
                      scope === option.id
                        ? 'rgb(139 92 246 / 0.15)'
                        : 'transparent',
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </Field>
        )}

        <Field label="Valor (R$)">
          <MoneyInput
            className="gc-input text-2xl font-black"
            value={amount}
            onChange={setAmount}
            autoFocus={!initial}
            ariaLabel="Valor em reais"
          />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label={type === 'transfer' ? 'De (origem)' : 'Conta'}>
            <select
              className="gc-input"
              value={accountId}
              onChange={(event) => setAccountId(event.target.value)}
            >
              <option value="">Escolha…</option>
              {activeAccounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {accountDisplayName(account)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Data">
            <input
              className="gc-input"
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </Field>
        </div>

        {type === 'transfer' ? (
          <Field
            label="Para (destino)"
            hint="Transferência não é receita nem despesa: só move o dinheiro entre suas contas."
          >
            <select
              className="gc-input"
              value={destinationId}
              onChange={(event) => setDestinationId(event.target.value)}
            >
              <option value="">Escolha…</option>
              {activeAccounts
                .filter((account) => account.id !== accountId)
                .map((account) => (
                  <option key={account.id} value={account.id}>
                    {accountDisplayName(account)}
                  </option>
                ))}
            </select>
          </Field>
        ) : (
          <Field label="Categoria">
            <div className="flex flex-wrap gap-2">
              {categories.map((category) => (
                <button
                  key={category.id}
                  type="button"
                  aria-pressed={categoryId === category.id}
                  onClick={() => setCategoryId(category.id)}
                  className="rounded-full border px-3 py-2 text-[13px] font-semibold"
                  style={{
                    borderColor:
                      categoryId === category.id
                        ? category.color
                        : 'var(--gc-border)',
                    background:
                      categoryId === category.id
                        ? `${category.color}40`
                        : 'transparent',
                  }}
                >
                  {category.name}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setCreatingCategory((value) => !value)}
                className="flex items-center gap-1 rounded-full border border-dashed px-3 py-2 text-[13px] font-semibold"
                style={{ borderColor: 'var(--gc-border)' }}
              >
                <Plus aria-hidden size={14} /> Nova
              </button>
            </div>
            {creatingCategory && (
              <span className="mt-2 flex gap-2">
                <input
                  className="gc-input flex-1"
                  value={newCategoryName}
                  onChange={(event) => setNewCategoryName(event.target.value)}
                  placeholder="Nome da categoria"
                  maxLength={40}
                  autoComplete="off"
                />
                <button
                  type="button"
                  onClick={() => void addCategory()}
                  className="rounded-2xl bg-[#8b5cf6] px-4 font-bold text-white"
                >
                  Criar
                </button>
              </span>
            )}
          </Field>
        )}

        <Field label="Descrição">
          <input
            className="gc-input"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder={
              type === 'income'
                ? 'Ex.: salário, venda, reembolso…'
                : type === 'transfer'
                  ? 'Ex.: guardar na reserva, pagar fatura…'
                  : 'Ex.: mercado, combustível, farmácia…'
            }
            maxLength={80}
            autoComplete="off"
          />
        </Field>

        <Field label="Situação">
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Situação">
            {(
              [
                { id: 'paid', label: 'Pago / recebido' },
                { id: 'pending', label: 'Pendente' },
              ] as const
            ).map((option) => (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={status === option.id}
                  aria-label={option.label}
                onClick={() => setStatus(option.id)}
                className="rounded-2xl border px-3 py-3 font-semibold"
                style={{
                  borderColor:
                    status === option.id ? '#a3e635' : 'var(--gc-border)',
                  background:
                    status === option.id
                      ? 'rgb(163 230 53 / 0.15)'
                      : 'transparent',
                }}
              >
                {option.label}
              </button>
            ))}
          </div>
          <span
            className="mt-1 block text-xs"
            style={{ color: 'var(--gc-muted)' }}
          >
            Pendente aparece na lista, mas só entra no saldo quando você marcar
            como pago.
          </span>
        </Field>


        {!initial && type !== 'transfer' && (
          <Field label="Parcelar ou repetir?">
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Parcelar ou repetir">
              {(
                [
                  { id: 'none', label: 'Uma vez' },
                  { id: 'installments', label: 'Parcelado' },
                  { id: 'recurring', label: 'Recorrente' },
                ] as const
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={plan === option.id}
                  aria-label={option.label}
                  onClick={() => setPlan(option.id)}
                  className="rounded-2xl border px-2 py-3 text-[13px] font-bold"
                  style={{
                    borderColor:
                      plan === option.id ? '#8b5cf6' : 'var(--gc-border)',
                    background:
                      plan === option.id
                        ? 'rgb(139 92 246 / 0.15)'
                        : 'transparent',
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {plan === 'installments' && (
              <span className="mt-3 block space-y-3">
                <span className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="mb-1 block text-sm font-medium">
                      Nº de parcelas
                    </span>
                    <input
                      className="gc-input"
                      type="number"
                      min={2}
                      max={120}
                      value={installmentCount}
                      onChange={(event) =>
                        setInstallmentCount(event.target.value)
                      }
                      aria-label="Número de parcelas"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-sm font-medium">
                      O valor acima é
                    </span>
                    <select
                      className="gc-input"
                      value={amountMode}
                      onChange={(event) =>
                        setAmountMode(
                          event.target.value as 'total' | 'perInstallment',
                        )
                      }
                      aria-label="Valor total ou por parcela"
                    >
                      <option value="total">o total</option>
                      <option value="perInstallment">cada parcela</option>
                    </select>
                  </label>
                </span>
                <span
                  className="block text-xs"
                  style={{ color: 'var(--gc-muted)' }}
                >
                  {(() => {
                    const cents = parseMoneyToCents(amount)
                    const count = Number(installmentCount)
                    if (!cents || cents <= 0 || count < 2 || count > 120) {
                      return 'As parcelas vencem mês a mês a partir da data escolhida e nascem pendentes (a primeira segue a situação abaixo).'
                    }
                    if (amountMode === 'total') {
                      const parts = splitInstallments(cents, count)
                      return `${count}x de ${formatBRL(parts[0])}${parts[count - 1] !== parts[0] ? ` (última de ${formatBRL(parts[count - 1])})` : ''} · total ${formatBRL(cents)}, mês a mês a partir da data escolhida.`
                    }
                    return `${count}x de ${formatBRL(cents)} · total ${formatBRL(cents * count)}, mês a mês a partir da data escolhida.`
                  })()}
                </span>
              </span>
            )}
            {plan === 'recurring' && (
              <span className="mt-3 block space-y-3">
                <span className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="mb-1 block text-sm font-medium">
                      Repete
                    </span>
                    <select
                      className="gc-input"
                      value={frequency}
                      onChange={(event) =>
                        setFrequency(event.target.value as RecurrenceFrequency)
                      }
                      aria-label="Frequência da recorrência"
                    >
                      {(Object.keys(FREQUENCY_LABELS) as RecurrenceFrequency[]).map(
                        (option) => (
                          <option key={option} value={option}>
                            {FREQUENCY_LABELS[option]}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-sm font-medium">
                      Até (opcional)
                    </span>
                    <input
                      className="gc-input"
                      type="date"
                      value={recurrenceEnd}
                      onChange={(event) => setRecurrenceEnd(event.target.value)}
                      aria-label="Data de fim da recorrência"
                    />
                  </label>
                </span>
                <span
                  className="block text-xs"
                  style={{ color: 'var(--gc-muted)' }}
                >
                  Gera os próximos 12 meses como pendentes, a partir da data
                  escolhida. Pendente só entra no saldo quando você marcar
                  como pago — ou quando o extrato importado confirmar.
                </span>
              </span>
            )}
          </Field>
        )}

        <Field label="Tags (opcional)" hint="Separe por vírgula: viagem, trabalho, casa">
          <input
            className="gc-input"
            value={tags}
            onChange={(event) => setTags(event.target.value)}
            placeholder="viagem, trabalho"
            autoComplete="off"
          />
        </Field>
        <Field label="Observação (opcional)">
          <textarea
            className="gc-input"
            value={observation}
            onChange={(event) => setObservation(event.target.value)}
            rows={2}
            maxLength={300}
          />
        </Field>
      </div>
    </Sheet>
  )
}

function transactionSign(tx: Transaction): string {
  if (tx.type === 'income') return '+'
  if (tx.type === 'expense') return '−'
  return '⇄'
}

export function TransactionRow({
  tx,
  data,
  onTap,
  onMarkPaid,
  hideAmount = false,
}: {
  tx: Transaction
  data: FinanceData
  onTap: () => void
  /** Marca pendente como pago em um toque, sem abrir a edição. */
  onMarkPaid?: (tx: Transaction) => void
  /** Olho da tela inicial: mascara o valor da linha. */
  hideAmount?: boolean
}) {
  const account = data.accounts.find((item) => item.id === tx.accountId)
  const destination = data.accounts.find(
    (item) => item.id === tx.destinationAccountId,
  )
  const category = data.categories.find((item) => item.id === tx.categoryId)
  return (
    <li className="flex items-center gap-2">
      <button
        type="button"
        onClick={onTap}
        className="flex min-w-0 flex-1 items-center gap-3 py-3 text-left"
        aria-label={`Editar ${tx.description}`}
      >
        <span
          aria-hidden
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl font-black"
          style={{
            background: `${category?.color ?? '#8B5CF6'}2e`,
            color: category?.color ?? '#8B5CF6',
          }}
        >
          {transactionSign(tx)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{tx.description}</span>
          <span
            className="block truncate text-xs"
            style={{ color: 'var(--gc-muted)' }}
          >
            {tx.type === 'transfer'
              ? `${account ? accountDisplayName(account) : 'Conta'} → ${destination ? accountDisplayName(destination) : 'Conta'}`
              : `${category?.name ?? 'Sem categoria'} · ${account ? accountDisplayName(account) : 'Conta'}`}
            {tx.tags.length > 0 ? ` · ${tx.tags.map((t) => `#${t}`).join(' ')}` : ''}
            {tx.seriesId && tx.installmentNumber
              ? ` · parcela ${tx.installmentNumber}/${tx.installmentTotal}`
              : tx.recurrenceId
                ? ' · recorrente'
                : ''}
          </span>
        </span>
        <span className="text-right">
          <span
            className={`block font-black whitespace-nowrap ${
              tx.type === 'income'
                ? 'text-[#65a30d] dark:text-[#a3e635]'
                : tx.type === 'expense'
                  ? 'text-[#e11d48] dark:text-[#fb7185]'
                  : ''
            }`}
          >
            {hideAmount
              ? 'R$ ••••'
              : `${tx.type === 'expense' ? '−' : tx.type === 'income' ? '+' : ''}${formatBRL(tx.amountCents)}`}
          </span>
          {tx.status === 'pending' && (
            <span className="text-[11px] font-bold text-[#d97706] dark:text-[#fbbf24]">
              pendente
            </span>
          )}
        </span>
      </button>
      {tx.status === 'pending' && onMarkPaid && (
        <button
          type="button"
          onClick={() => onMarkPaid(tx)}
          aria-label={`Marcar como pago: ${tx.description}`}
          title="Marcar como pago"
          className="shrink-0 rounded-full bg-[#a3e635]/25 p-2.5 text-[#65a30d] dark:text-[#a3e635]"
        >
          <Check aria-hidden size={18} strokeWidth={3} />
        </button>
      )}
    </li>
  )
}

/**
 * Busca de lançamento por nome ou valor: descrição, observação, categoria,
 * tags e o valor digitado ("45,90", "45.90" ou "4590" centavos batem).
 */
export function transactionMatchesSearch(
  tx: Transaction,
  term: string,
  categories: Category[],
): boolean {
  const normalized = term.trim().toLowerCase()
  if (!normalized) return true
  const category = categories.find((c) => c.id === tx.categoryId)
  const haystack = [
    tx.description,
    tx.observation ?? '',
    category?.name ?? '',
    ...tx.tags,
  ]
    .join(' ')
    .toLowerCase()
  if (haystack.includes(normalized)) return true
  const cents = parseMoneyToCents(normalized)
  if (cents !== null && Math.abs(cents) === tx.amountCents) return true
  const digits = normalized.replace(/\D/g, '')
  return digits.length > 0 && String(tx.amountCents) === digits
}

export function TransactionsScreen({
  profile,
  data,
  month,
  onShiftMonth,
  onChanged,
  onNew,
  onEdit,
  initialSearch = '',
  initialCategoryId = '',
}: {
  profile: Profile
  data: FinanceData
  month: FinancialMonth
  onShiftMonth: (delta: number) => void
  onChanged: () => Promise<void>
  onNew: () => void
  onEdit: (tx: Transaction) => void
  /** Busca/categoria vindas da tela inicial. */
  initialSearch?: string
  initialCategoryId?: string
}) {
  const [search, setSearch] = useState(initialSearch)
  const [typeFilter, setTypeFilter] = useState<'all' | TransactionType>('all')
  const [accountFilter, setAccountFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState(initialCategoryId)

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase()
    return data.transactions.filter((tx) => {
      if (tx.date < month.start || tx.date >= month.endExclusive) return false
      if (typeFilter !== 'all' && tx.type !== typeFilter) return false
      if (
        accountFilter &&
        tx.accountId !== accountFilter &&
        tx.destinationAccountId !== accountFilter
      ) {
        return false
      }
      if (categoryFilter === '__none__') {
        if (tx.categoryId) return false
      } else if (categoryFilter && tx.categoryId !== categoryFilter) return false
      if (term && !transactionMatchesSearch(tx, term, data.categories)) {
        return false
      }
      return true
    })
  }, [data, month, search, typeFilter, accountFilter, categoryFilter])

  const totals = periodTotals(visible)
  const byDay = useMemo(() => {
    const groups = new Map<string, Transaction[]>()
    for (const tx of visible) {
      const list = groups.get(tx.date) ?? []
      list.push(tx)
      groups.set(tx.date, list)
    }
    return [...groups.entries()].sort((a, b) => b[0].localeCompare(a[0]))
  }, [visible])

  const hasFilters =
    search || typeFilter !== 'all' || accountFilter || categoryFilter

  return (
    <div className="space-y-4">
      <section className="gc-card p-4">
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
          <h2 className="flex-1 text-center font-black">
            {month.label}
          </h2>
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
        <div className="mt-3">
          <MoneyTotals
            incomeCents={totals.incomeCents}
            expenseCents={totals.expenseCents}
            resultCents={totals.resultCents}
          />
        </div>
        {(totals.pendingIncomeCents > 0 || totals.pendingExpenseCents > 0) && (
          <p className="mt-2 text-center text-xs font-semibold text-[#d97706] dark:text-[#fbbf24]">
            Pendente: {formatBRL(totals.pendingIncomeCents)} a receber ·{' '}
            {formatBRL(totals.pendingExpenseCents)} a pagar (fora dos totais)
          </p>
        )}
      </section>

      <section className="gc-card space-y-3 p-4">
        <label className="relative block">
          <Search
            aria-hidden
            size={18}
            className="absolute top-1/2 left-3 -translate-y-1/2"
            style={{ color: 'var(--gc-muted)' }}
          />
          <input
            className="gc-input pl-10"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar lançamento pelo nome ou valor…"
            aria-label="Buscar lançamentos"
            autoComplete="off"
          />
        </label>
        <div className="grid grid-cols-3 gap-2">
          <select
            className="gc-input px-2 text-sm"
            value={typeFilter}
            onChange={(event) =>
              setTypeFilter(event.target.value as 'all' | TransactionType)
            }
            aria-label="Filtrar por tipo"
          >
            <option value="all">Todos</option>
            <option value="expense">Despesas</option>
            <option value="income">Receitas</option>
            <option value="transfer">Transferências</option>
          </select>
          <select
            className="gc-input px-2 text-sm"
            value={accountFilter}
            onChange={(event) => setAccountFilter(event.target.value)}
            aria-label="Filtrar por conta"
          >
            <option value="">Conta: todas</option>
            {data.accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {accountDisplayName(account)}
              </option>
            ))}
          </select>
          <select
            className="gc-input px-2 text-sm"
            value={categoryFilter}
            onChange={(event) => setCategoryFilter(event.target.value)}
            aria-label="Filtrar por categoria"
          >
            <option value="">Categoria: todas</option>
            {data.categories
              .filter((category) => !category.archived)
              .map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
          </select>
        </div>
        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setSearch('')
              setTypeFilter('all')
              setAccountFilter('')
              setCategoryFilter('')
            }}
            className="text-sm font-semibold text-[#8b5cf6]"
          >
            Limpar filtros
          </button>
        )}
      </section>

      {visible.length === 0 ? (
        <section className="gc-card p-6 text-center">
          <p className="font-bold">Nenhum lançamento neste mês</p>
          <p className="mt-1 text-sm" style={{ color: 'var(--gc-muted)' }}>
            {hasFilters
              ? 'Nada bate com a busca/filtros. Limpe os filtros ou lance um novo.'
              : 'Toque no botão + para lançar a primeira receita ou despesa.'}
          </p>
          <button
            type="button"
            onClick={onNew}
            className="mt-4 rounded-2xl bg-[#a3e635] px-5 py-3 font-black text-[#0b1020]"
          >
            + Novo lançamento
          </button>
        </section>
      ) : (
        byDay.map(([date, dayTransactions]) => (
          <section key={date} className="gc-card px-4 py-2">
            <h3
              className="pt-2 text-xs font-black tracking-wide uppercase"
              style={{ color: 'var(--gc-muted)' }}
            >
              {formatDateBR(date)}
              {date === todayISO() ? ' · hoje' : ''}
            </h3>
            <ul className="divide-y" style={{ borderColor: 'var(--gc-border)' }}>
              {dayTransactions.map((tx) => (
                <TransactionRow
                  key={tx.id}
                  tx={tx}
                  data={data}
                  onTap={() => onEdit(tx)}
                  onMarkPaid={(pending) =>
                    void setTransactionStatus(
                      profile.id,
                      pending.id,
                      'paid',
                    ).then(onChanged)
                  }
                />
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  )
}

import { useState } from 'react'
import {
  Archive,
  ArchiveRestore,
  Check,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat,
  Target,
  Trash2,
} from 'lucide-react'
import {
  ACCOUNT_COLORS,
  accountDisplayName,
  centsToInput,
  formatDateBR,
  parseMoneyToCents,
  todayISO,
} from './domain/finance'
import { formatBRL, type Profile } from './domain/profile'
import {
  FREQUENCY_LABELS,
  goalProgress,
  type Goal,
  type Recurrence,
  type RecurrenceFrequency,
} from './domain/planning'
import {
  addGoalContribution,
  createGoal,
  createRecurrence,
  deleteGoalContribution,
  deleteRecurrence,
  endRecurrence,
  setGoalStatus,
  setRecurrencePaused,
  updateGoal,
  updateRecurrence,
} from './application/planning'
import { Field, Sheet, moneyClass, type FinanceData } from './finance-ui'

// ------------------------------------------------------------ recorrências

function RecurrenceFormSheet({
  profile,
  data,
  initial,
  onClose,
  onSaved,
}: {
  profile: Profile
  data: FinanceData
  initial?: Recurrence
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const activeAccounts = data.accounts.filter((account) => !account.archived)
  const [type, setType] = useState<'income' | 'expense'>(
    initial?.type ?? 'expense',
  )
  const [amount, setAmount] = useState(
    initial ? centsToInput(initial.amountCents) : '',
  )
  const [accountId, setAccountId] = useState(
    initial?.accountId ?? activeAccounts[0]?.id ?? '',
  )
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [frequency, setFrequency] = useState<RecurrenceFrequency>(
    initial?.frequency ?? 'monthly',
  )
  const [startDate, setStartDate] = useState(initial?.startDate ?? todayISO())
  const [endDate, setEndDate] = useState(initial?.endDate ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const categories = data.categories.filter(
    (category) =>
      !category.archived &&
      category.kind === (type === 'income' ? 'income' : 'expense'),
  )

  async function submit() {
    const amountCents = parseMoneyToCents(amount)
    if (amountCents === null || amountCents <= 0) {
      setError('Informe um valor maior que zero, ex.: 1.500,00.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const input = {
        type,
        amountCents,
        accountId,
        categoryId,
        description,
        tags: initial?.tags ?? [],
        frequency,
        startDate,
        endDate: endDate || undefined,
      }
      if (initial) await updateRecurrence(profile.id, initial.id, input)
      else await createRecurrence(profile.id, input)
      await onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar.')
      setSaving(false)
    }
  }

  return (
    <Sheet
      title={initial ? 'Editar recorrência' : 'Nova recorrência'}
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
            className="w-full rounded-2xl bg-[#a3e635] px-4 py-3.5 font-black text-[#0b1020] disabled:opacity-60"
          >
            {saving ? 'Salvando…' : initial ? 'Salvar recorrência' : 'Criar recorrência'}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo">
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
              aria-checked={type === option.id}
                  aria-label={option.label}
              onClick={() => {
                setType(option.id)
                setCategoryId('')
              }}
              className="rounded-2xl border px-3 py-3 font-bold"
              style={{
                borderColor: type === option.id ? '#8b5cf6' : 'var(--gc-border)',
                background:
                  type === option.id ? 'rgb(139 92 246 / 0.15)' : 'transparent',
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
        <Field label="Descrição">
          <input
            className="gc-input"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Ex.: aluguel, salário, assinatura…"
            maxLength={80}
            autoComplete="off"
          />
        </Field>
        <Field label="Valor (R$)">
          <input
            className="gc-input text-2xl font-black"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            inputMode="decimal"
            placeholder="0,00"
            aria-label="Valor em reais"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Conta">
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
          <Field label="Categoria">
            <select
              className="gc-input"
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
            >
              <option value="">Escolha…</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Repete">
            <select
              className="gc-input"
              value={frequency}
              onChange={(event) =>
                setFrequency(event.target.value as RecurrenceFrequency)
              }
              aria-label="Frequência"
            >
              {(Object.keys(FREQUENCY_LABELS) as RecurrenceFrequency[]).map(
                (option) => (
                  <option key={option} value={option}>
                    {FREQUENCY_LABELS[option]}
                  </option>
                ),
              )}
            </select>
          </Field>
          <Field label="Começa em">
            <input
              className="gc-input"
              type="date"
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
            />
          </Field>
          <Field label="Até (opcional)">
            <input
              className="gc-input"
              type="date"
              value={endDate}
              onChange={(event) => setEndDate(event.target.value)}
            />
          </Field>
        </div>
        <p className="text-xs" style={{ color: 'var(--gc-muted)' }}>
          {initial
            ? 'Salvar atualiza as ocorrências pendentes de hoje em diante. O que já foi pago não muda.'
            : 'Gera os próximos 12 meses como pendentes. Pendente só entra no saldo quando você marcar como pago — ou quando o extrato importado confirmar.'}
        </p>
      </div>
    </Sheet>
  )
}

export function RecurrencesSection({
  profile,
  data,
  onChanged,
}: {
  profile: Profile
  data: FinanceData
  onChanged: () => Promise<void>
}) {
  const [editing, setEditing] = useState<Recurrence | 'new' | null>(null)
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null)
  const recurrences = data.recurrences ?? []
  const today = todayISO()

  function nextPending(recurrence: Recurrence) {
    return data.transactions
      .filter(
        (tx) =>
          tx.recurrenceId === recurrence.id &&
          tx.status === 'pending' &&
          tx.date >= today,
      )
      .sort((a, b) => a.date.localeCompare(b.date))[0]
  }

  return (
    <section className="gc-card p-5">
      <div className="flex items-center gap-2">
        <h3 className="flex flex-1 items-center gap-2 font-bold">
          <Repeat aria-hidden size={18} className="text-[#8b5cf6]" />
          Recorrências
        </h3>
        <button
          type="button"
          onClick={() => setEditing('new')}
          className="flex items-center gap-1 rounded-full bg-[#8b5cf6] px-3 py-1.5 text-sm font-bold text-white"
        >
          <Plus aria-hidden size={16} /> Nova
        </button>
      </div>
      {recurrences.length === 0 ? (
        <p className="mt-2 text-sm" style={{ color: 'var(--gc-muted)' }}>
          Aluguel, salário, assinaturas: cadastre uma vez e os próximos meses
          já nascem pendentes, sem você lançar de novo.
        </p>
      ) : (
        <ul className="divide-y" style={{ borderColor: 'var(--gc-border)' }}>
          {recurrences.map((recurrence) => {
            const next = nextPending(recurrence)
            const account = data.accounts.find(
              (item) => item.id === recurrence.accountId,
            )
            return (
              <li key={recurrence.id} className="py-3">
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold">
                      {recurrence.description}
                    </p>
                    <p className="text-xs" style={{ color: 'var(--gc-muted)' }}>
                      {FREQUENCY_LABELS[recurrence.frequency]} ·{' '}
                      {account ? accountDisplayName(account) : 'Conta'}
                      {recurrence.status === 'paused'
                        ? ' · pausada'
                        : recurrence.status === 'ended'
                          ? ' · encerrada'
                          : next
                            ? ` · próxima em ${formatDateBR(next.date)}`
                            : ''}
                      {recurrence.endDate
                        ? ` · até ${formatDateBR(recurrence.endDate)}`
                        : ''}
                    </p>
                  </div>
                  <p
                    className={`font-black whitespace-nowrap ${
                      recurrence.type === 'income'
                        ? 'text-[#65a30d] dark:text-[#a3e635]'
                        : 'text-[#e11d48] dark:text-[#fb7185]'
                    }`}
                  >
                    {recurrence.type === 'income' ? '+' : '−'}
                    {formatBRL(recurrence.amountCents)}
                  </p>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setEditing(recurrence)}
                    className="flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold"
                    style={{ background: 'var(--gc-surface-2)' }}
                  >
                    <Pencil aria-hidden size={13} /> Editar
                  </button>
                  {recurrence.status === 'active' && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          void setRecurrencePaused(
                            profile.id,
                            recurrence.id,
                            true,
                          ).then(onChanged)
                        }
                        className="flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold"
                        style={{ background: 'var(--gc-surface-2)' }}
                      >
                        <Pause aria-hidden size={13} /> Pausar
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void endRecurrence(profile.id, recurrence.id).then(
                            onChanged,
                          )
                        }
                        className="rounded-full px-3 py-1.5 text-xs font-bold"
                        style={{ background: 'var(--gc-surface-2)' }}
                      >
                        Encerrar
                      </button>
                    </>
                  )}
                  {recurrence.status === 'paused' && (
                    <button
                      type="button"
                      onClick={() =>
                        void setRecurrencePaused(
                          profile.id,
                          recurrence.id,
                          false,
                        ).then(onChanged)
                      }
                      className="flex items-center gap-1 rounded-full bg-[#a3e635]/25 px-3 py-1.5 text-xs font-bold text-[#65a30d] dark:text-[#a3e635]"
                    >
                      <Play aria-hidden size={13} /> Retomar
                    </button>
                  )}
                  {confirmingDelete === recurrence.id ? (
                    <button
                      type="button"
                      onClick={() =>
                        void deleteRecurrence(profile.id, recurrence.id).then(
                          async () => {
                            setConfirmingDelete(null)
                            await onChanged()
                          },
                        )
                      }
                      className="rounded-full bg-[#e11d48] px-3 py-1.5 text-xs font-bold text-white"
                    >
                      Excluir regra e pendentes futuros
                    </button>
                  ) : (
                    <button
                      type="button"
                      aria-label={`Excluir ${recurrence.description}`}
                      onClick={() => setConfirmingDelete(recurrence.id)}
                      className="flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold text-[#fb7185]"
                      style={{ background: 'var(--gc-surface-2)' }}
                    >
                      <Trash2 aria-hidden size={13} /> Excluir
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {editing && (
        <RecurrenceFormSheet
          profile={profile}
          data={data}
          initial={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={onChanged}
        />
      )}
    </section>
  )
}

// ------------------------------------------------------------------- metas

function GoalFormSheet({
  profile,
  data,
  initial,
  onClose,
  onSaved,
}: {
  profile: Profile
  data: FinanceData
  initial?: Goal
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const activeAccounts = data.accounts.filter((account) => !account.archived)
  const [name, setName] = useState(initial?.name ?? '')
  const [target, setTarget] = useState(
    initial ? centsToInput(initial.targetCents) : '',
  )
  const [deadline, setDeadline] = useState(initial?.deadline ?? '')
  const [accountId, setAccountId] = useState(initial?.accountId ?? '')
  const [color, setColor] = useState(initial?.color ?? ACCOUNT_COLORS[1])
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function submit() {
    const targetCents = parseMoneyToCents(target)
    if (targetCents === null || targetCents <= 0) {
      setError('Informe o valor alvo, ex.: 5.000,00.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const input = {
        name,
        targetCents,
        deadline: deadline || undefined,
        accountId: accountId || undefined,
        color,
      }
      if (initial) await updateGoal(profile.id, initial.id, input)
      else await createGoal(profile.id, input)
      await onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar.')
      setSaving(false)
    }
  }

  return (
    <Sheet
      title={initial ? 'Editar meta' : 'Nova meta'}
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
            className="w-full rounded-2xl bg-[#a3e635] px-4 py-3.5 font-black text-[#0b1020] disabled:opacity-60"
          >
            {saving ? 'Salvando…' : initial ? 'Salvar meta' : 'Criar meta'}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <Field label="Nome da meta">
          <input
            className="gc-input"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Ex.: reserva de emergência, viagem…"
            maxLength={60}
            autoComplete="off"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Valor alvo (R$)">
            <input
              className="gc-input text-xl font-black"
              value={target}
              onChange={(event) => setTarget(event.target.value)}
              inputMode="decimal"
              placeholder="0,00"
              aria-label="Valor alvo em reais"
            />
          </Field>
          <Field label="Prazo (opcional)">
            <input
              className="gc-input"
              type="date"
              value={deadline}
              onChange={(event) => setDeadline(event.target.value)}
            />
          </Field>
        </div>
        <Field
          label="Conta vinculada (opcional)"
          hint="Onde o dinheiro da meta fica guardado. Com conta vinculada, cada aporte vira uma transferência para ela — não conta como gasto nem receita. Sem conta vinculada, o aporte é só registro de progresso."
        >
          <select
            className="gc-input"
            value={accountId}
            onChange={(event) => setAccountId(event.target.value)}
          >
            <option value="">Sem conta vinculada</option>
            {activeAccounts.map((account) => (
              <option key={account.id} value={account.id}>
                {accountDisplayName(account)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Cor">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Cor da meta">
            {ACCOUNT_COLORS.map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={color === option}
                aria-label={`Cor ${option}`}
                onClick={() => setColor(option)}
                className="h-9 w-9 rounded-full border-2"
                style={{
                  background: option,
                  borderColor:
                    color === option ? 'var(--gc-text)' : 'transparent',
                }}
              />
            ))}
          </div>
        </Field>
      </div>
    </Sheet>
  )
}

function ContributionSheet({
  profile,
  data,
  goal,
  onClose,
  onSaved,
}: {
  profile: Profile
  data: FinanceData
  goal: Goal
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const activeAccounts = data.accounts.filter((account) => !account.archived)
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayISO())
  const [sourceId, setSourceId] = useState(
    activeAccounts.find((account) => account.id !== goal.accountId)?.id ?? '',
  )
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const linked = data.accounts.find((account) => account.id === goal.accountId)

  async function submit() {
    const amountCents = parseMoneyToCents(amount)
    if (amountCents === null || amountCents <= 0) {
      setError('Informe o valor do aporte, ex.: 200,00.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await addGoalContribution(profile.id, goal.id, {
        amountCents,
        date,
        sourceAccountId: sourceId || undefined,
        note,
      })
      await onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar.')
      setSaving(false)
    }
  }

  return (
    <Sheet
      title={`Aportar em ${goal.name}`}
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
            className="w-full rounded-2xl bg-[#a3e635] px-4 py-3.5 font-black text-[#0b1020] disabled:opacity-60"
          >
            {saving ? 'Salvando…' : 'Registrar aporte'}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <Field label="Valor do aporte (R$)">
          <input
            className="gc-input text-2xl font-black"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            inputMode="decimal"
            placeholder="0,00"
            autoFocus
            aria-label="Valor do aporte em reais"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Sai de">
            <select
              className="gc-input"
              value={sourceId}
              onChange={(event) => setSourceId(event.target.value)}
            >
              <option value="">Só registrar</option>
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
        <p className="text-xs" style={{ color: 'var(--gc-muted)' }}>
          {linked
            ? `O aporte vira uma transferência para ${accountDisplayName(linked)} — move o dinheiro sem contar como gasto nem receita. Se escolher "Só registrar" ou a própria conta da meta, nenhum saldo muda.`
            : 'Esta meta não tem conta vinculada: o aporte é só registro de progresso e nenhum saldo muda. Vincule uma conta ao editar a meta para o dinheiro se mover de verdade.'}
        </p>
        <Field label="Observação (opcional)">
          <input
            className="gc-input"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={120}
            autoComplete="off"
          />
        </Field>
      </div>
    </Sheet>
  )
}

export function GoalsSection({
  profile,
  data,
  onChanged,
}: {
  profile: Profile
  data: FinanceData
  onChanged: () => Promise<void>
}) {
  const [editing, setEditing] = useState<Goal | 'new' | null>(null)
  const [contributing, setContributing] = useState<Goal | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)
  const goals = data.goals ?? []
  const contributions = data.goalContributions ?? []
  const today = todayISO()
  const active = goals.filter((goal) => goal.status !== 'archived')
  const archived = goals.filter((goal) => goal.status === 'archived')

  function goalCard(goal: Goal) {
    const mine = contributions.filter(
      (contribution) => contribution.goalId === goal.id,
    )
    const progress = goalProgress(goal, mine, today)
    const linked = data.accounts.find(
      (account) => account.id === goal.accountId,
    )
    return (
      <li
        key={goal.id}
        className="py-3"
        style={{ opacity: goal.status === 'archived' ? 0.55 : 1 }}
      >
        <div className="flex items-center gap-3">
          <span
            aria-hidden
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
            style={{ background: `${goal.color}2e`, color: goal.color }}
          >
            <Target size={20} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-bold">
              {goal.name}
              {goal.status === 'completed' ? ' · concluída 🎉' : ''}
              {goal.status === 'archived' ? ' · arquivada' : ''}
            </p>
            <p className="text-xs" style={{ color: 'var(--gc-muted)' }}>
              {formatBRL(progress.savedCents)} de {formatBRL(goal.targetCents)}
              {linked ? ` · em ${accountDisplayName(linked)}` : ''}
              {goal.deadline ? ` · até ${formatDateBR(goal.deadline)}` : ''}
            </p>
          </div>
          <p className="font-black whitespace-nowrap">{progress.percent}%</p>
        </div>
        <div
          className="mt-2 h-3 overflow-hidden rounded-full"
          style={{ background: 'var(--gc-surface-2)' }}
          role="progressbar"
          aria-valuenow={progress.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Progresso de ${goal.name}`}
        >
          <div
            className="h-full rounded-full"
            style={{ width: `${progress.percent}%`, background: goal.color }}
          />
        </div>
        <p className="mt-1.5 text-xs" style={{ color: 'var(--gc-muted)' }}>
          {progress.reached
            ? 'Meta alcançada!'
            : `Faltam ${formatBRL(progress.remainingCents)}` +
              (progress.monthlyPaceCents !== null
                ? progress.monthsLeft === 0
                  ? ' · prazo vencido'
                  : ` · guarde ${formatBRL(progress.monthlyPaceCents)}/mês para chegar no prazo`
                : '')}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {goal.status === 'active' && (
            <button
              type="button"
              onClick={() => setContributing(goal)}
              className="flex items-center gap-1 rounded-full bg-[#a3e635] px-3 py-1.5 text-xs font-black text-[#0b1020]"
            >
              <Plus aria-hidden size={13} /> Aportar
            </button>
          )}
          <button
            type="button"
            onClick={() => setEditing(goal)}
            className="flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold"
            style={{ background: 'var(--gc-surface-2)' }}
          >
            <Pencil aria-hidden size={13} /> Editar
          </button>
          {mine.length > 0 && (
            <button
              type="button"
              aria-expanded={expanded === goal.id}
              onClick={() =>
                setExpanded(expanded === goal.id ? null : goal.id)
              }
              className="rounded-full px-3 py-1.5 text-xs font-bold"
              style={{ background: 'var(--gc-surface-2)' }}
            >
              {mine.length} {mine.length === 1 ? 'aporte' : 'aportes'}
            </button>
          )}
          {goal.status === 'active' && (
            <button
              type="button"
              onClick={() =>
                void setGoalStatus(profile.id, goal.id, 'completed').then(
                  onChanged,
                )
              }
              className="flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold"
              style={{ background: 'var(--gc-surface-2)' }}
            >
              <Check aria-hidden size={13} /> Concluir
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              void setGoalStatus(
                profile.id,
                goal.id,
                goal.status === 'archived' ? 'active' : 'archived',
              ).then(onChanged)
            }
            className="flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold"
            style={{ background: 'var(--gc-surface-2)' }}
          >
            {goal.status === 'archived' ? (
              <>
                <ArchiveRestore aria-hidden size={13} /> Reativar
              </>
            ) : (
              <>
                <Archive aria-hidden size={13} /> Arquivar
              </>
            )}
          </button>
        </div>
        {expanded === goal.id && (
          <ul className="mt-2 space-y-1">
            {mine.map((contribution) => (
              <li
                key={contribution.id}
                className="flex items-center gap-2 text-sm"
              >
                <span className="flex-1" style={{ color: 'var(--gc-muted)' }}>
                  {formatDateBR(contribution.date)}
                  {contribution.note ? ` · ${contribution.note}` : ''}
                  {contribution.transactionId ? ' · transferência' : ' · só registro'}
                </span>
                <span className={`font-bold ${moneyClass(contribution.amountCents)}`}>
                  {formatBRL(contribution.amountCents)}
                </span>
                <button
                  type="button"
                  aria-label="Excluir aporte"
                  onClick={() =>
                    void deleteGoalContribution(
                      profile.id,
                      contribution.id,
                    ).then(onChanged)
                  }
                  className="rounded-full p-1.5 text-[#fb7185]"
                  style={{ background: 'var(--gc-surface-2)' }}
                >
                  <Trash2 aria-hidden size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </li>
    )
  }

  return (
    <section className="gc-card p-5">
      <div className="flex items-center gap-2">
        <h3 className="flex flex-1 items-center gap-2 font-bold">
          <Target aria-hidden size={18} className="text-[#a3e635]" />
          Metas
        </h3>
        <button
          type="button"
          onClick={() => setEditing('new')}
          className="flex items-center gap-1 rounded-full bg-[#8b5cf6] px-3 py-1.5 text-sm font-bold text-white"
        >
          <Plus aria-hidden size={16} /> Nova
        </button>
      </div>
      {goals.length === 0 ? (
        <p className="mt-2 text-sm" style={{ color: 'var(--gc-muted)' }}>
          Reserva de emergência, viagem, trocar de celular: crie uma meta,
          aporte quando der e veja quanto falta e o ritmo por mês.
        </p>
      ) : (
        <>
          <ul className="divide-y" style={{ borderColor: 'var(--gc-border)' }}>
            {active.map(goalCard)}
          </ul>
          {archived.length > 0 && (
            <ul className="divide-y" style={{ borderColor: 'var(--gc-border)' }}>
              {archived.map(goalCard)}
            </ul>
          )}
        </>
      )}
      {editing && (
        <GoalFormSheet
          profile={profile}
          data={data}
          initial={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={onChanged}
        />
      )}
      {contributing && (
        <ContributionSheet
          profile={profile}
          data={data}
          goal={contributing}
          onClose={() => setContributing(null)}
          onSaved={onChanged}
        />
      )}
    </section>
  )
}

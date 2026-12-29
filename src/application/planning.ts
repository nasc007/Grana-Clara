import {
  isValidISODate,
  normalizeTags,
  todayISO,
  type Transaction,
  type TransactionStatus,
} from '../domain/finance'
import {
  addDaysISO,
  addMonthsISO,
  generationHorizon,
  installmentDescription,
  occurrenceDates,
  splitInstallments,
  stripInstallmentSuffix,
  type Goal,
  type GoalContribution,
  type GoalStatus,
  type Recurrence,
  type RecurrenceFrequency,
} from '../domain/planning'
import { db } from '../infrastructure/db'
import {
  validateTransactionInput,
  type TransactionInput,
} from './finance'

function newId(): string {
  return crypto.randomUUID()
}

function nowISO(): string {
  return new Date().toISOString()
}

async function requireProfile(profileId: string): Promise<void> {
  const profile = await db.profiles.get(profileId)
  if (!profile) throw new Error('Perfil não encontrado.')
}

// ---------------------------------------------------------------- parcelas

export interface InstallmentInput {
  type: 'income' | 'expense'
  /** Valor total ou valor de cada parcela, conforme `amountMode`. */
  amountCents: number
  amountMode: 'total' | 'perInstallment'
  count: number
  /** Data da primeira parcela. */
  firstDate: string
  accountId: string
  categoryId: string
  description: string
  observation?: string
  tags: string[] | string
  /** Situação da primeira parcela; as demais nascem pendentes. */
  firstStatus: TransactionStatus
}

/**
 * Cria a série parcelada: N lançamentos mensais ligados por `seriesId`,
 * descrição "nome (i/N)". Com valor total, a soma fecha o total com os
 * centavos de resto na última parcela.
 */
export async function createInstallments(
  profileId: string,
  input: InstallmentInput,
): Promise<Transaction[]> {
  await requireProfile(profileId)
  if (!Number.isInteger(input.count) || input.count < 2 || input.count > 120) {
    throw new Error('Informe de 2 a 120 parcelas.')
  }
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    throw new Error('Informe um valor maior que zero.')
  }
  const amounts =
    input.amountMode === 'total'
      ? splitInstallments(input.amountCents, input.count)
      : Array.from({ length: input.count }, () => input.amountCents)
  if (amounts.some((amount) => amount <= 0)) {
    throw new Error('Valor muito pequeno para tantas parcelas.')
  }
  const baseDescription =
    stripInstallmentSuffix(input.description.trim()) ||
    (input.type === 'income' ? 'Receita parcelada' : 'Compra parcelada')
  // Valida conta/categoria/data usando a primeira parcela como referência.
  const clean = await validateTransactionInput(profileId, {
    type: input.type,
    amountCents: amounts[0],
    date: input.firstDate,
    accountId: input.accountId,
    categoryId: input.categoryId,
    description: baseDescription,
    observation: input.observation,
    tags: input.tags,
    status: input.firstStatus,
  })
  const seriesId = newId()
  const now = nowISO()
  const transactions: Transaction[] = amounts.map((amountCents, index) => ({
    id: newId(),
    profileId,
    ...clean,
    amountCents,
    date: addMonthsISO(input.firstDate, index),
    description: installmentDescription(baseDescription, index + 1, input.count),
    status: index === 0 ? input.firstStatus : 'pending',
    origin: 'installment',
    seriesId,
    installmentNumber: index + 1,
    installmentTotal: input.count,
    createdAt: now,
    updatedAt: now,
  }))
  await db.transactions.bulkAdd(transactions)
  return transactions
}

export type SeriesScope = 'one' | 'fromHere' | 'all'

async function seriesTransactions(
  profileId: string,
  anchor: Transaction,
  scope: SeriesScope,
): Promise<Transaction[]> {
  if (scope === 'one' || (!anchor.seriesId && !anchor.recurrenceId)) {
    return [anchor]
  }
  const all = await db.transactions
    .where('profileId')
    .equals(profileId)
    .toArray()
  const siblings = all.filter(
    (tx) =>
      (anchor.seriesId && tx.seriesId === anchor.seriesId) ||
      (anchor.recurrenceId && tx.recurrenceId === anchor.recurrenceId),
  )
  const selected =
    scope === 'all'
      ? siblings
      : siblings.filter((tx) => tx.date >= anchor.date)
  return selected.length > 0 ? selected : [anchor]
}

/**
 * Edita lançamento de série (parcela/recorrência) com escopo:
 * - 'one': só este (inclusive data e situação);
 * - 'fromHere'/'all': valor, categoria, conta, descrição base, tags e
 *   observação valem para os selecionados, mas data e situação de cada um
 *   são preservadas — passado pago nunca muda de situação sem querer.
 * Na recorrência, 'fromHere'/'all' também atualiza a regra, para as
 * próximas ocorrências geradas já nascerem com o valor novo.
 */
export async function updateSeriesTransaction(
  profileId: string,
  transactionId: string,
  input: TransactionInput,
  scope: SeriesScope,
): Promise<{ updated: number }> {
  const anchor = await db.transactions.get(transactionId)
  if (!anchor || anchor.profileId !== profileId) {
    throw new Error('Lançamento não encontrado neste perfil.')
  }
  const clean = await validateTransactionInput(profileId, input)
  const targets = await seriesTransactions(profileId, anchor, scope)
  const now = nowISO()
  const baseDescription = stripInstallmentSuffix(clean.description)
  await db.transaction('rw', db.transactions, db.recurrences, async () => {
    for (const tx of targets) {
      const isAnchor = tx.id === anchor.id
      const next: Transaction = {
        ...tx,
        type: clean.type,
        amountCents: clean.amountCents,
        accountId: clean.accountId,
        destinationAccountId: clean.destinationAccountId,
        categoryId: clean.categoryId,
        description:
          tx.installmentNumber && tx.installmentTotal
            ? installmentDescription(
                baseDescription,
                tx.installmentNumber,
                tx.installmentTotal,
              )
            : clean.description,
        observation: clean.observation,
        tags: clean.tags,
        date: scope === 'one' || isAnchor ? clean.date : tx.date,
        status: scope === 'one' ? clean.status : tx.status,
        updatedAt: now,
      }
      await db.transactions.put(next)
    }
    if (scope !== 'one' && anchor.recurrenceId && clean.type !== 'transfer') {
      const recurrence = await db.recurrences.get(anchor.recurrenceId)
      if (recurrence && recurrence.profileId === profileId) {
        await db.recurrences.put({
          ...recurrence,
          type: clean.type,
          amountCents: clean.amountCents,
          accountId: clean.accountId,
          categoryId: clean.categoryId ?? recurrence.categoryId,
          description: clean.description,
          observation: clean.observation,
          tags: clean.tags,
          updatedAt: now,
        })
      }
    }
  })
  return { updated: targets.length }
}

/** Exclui lançamento de série com escopo (só esta / esta e próximas / todas). */
export async function deleteSeriesTransaction(
  profileId: string,
  transactionId: string,
  scope: SeriesScope,
): Promise<{ deleted: number }> {
  const anchor = await db.transactions.get(transactionId)
  if (!anchor || anchor.profileId !== profileId) {
    throw new Error('Lançamento não encontrado neste perfil.')
  }
  const targets = await seriesTransactions(profileId, anchor, scope)
  await db.transactions.bulkDelete(targets.map((tx) => tx.id))
  return { deleted: targets.length }
}

/** Marca pendente como pago em um toque (e o caminho inverso). */
export async function setTransactionStatus(
  profileId: string,
  transactionId: string,
  status: TransactionStatus,
): Promise<Transaction> {
  const current = await db.transactions.get(transactionId)
  if (!current || current.profileId !== profileId) {
    throw new Error('Lançamento não encontrado neste perfil.')
  }
  const next = { ...current, status, updatedAt: nowISO() }
  await db.transactions.put(next)
  return next
}

// ------------------------------------------------------------ recorrências

export interface RecurrenceInput {
  type: 'income' | 'expense'
  amountCents: number
  accountId: string
  categoryId: string
  description: string
  observation?: string
  tags: string[] | string
  frequency: RecurrenceFrequency
  startDate: string
  endDate?: string
  /** Situação da primeira ocorrência, se ela já venceu/é hoje. */
  firstStatus?: TransactionStatus
}

async function validateRecurrenceInput(
  profileId: string,
  input: RecurrenceInput,
): Promise<Omit<Recurrence, 'id' | 'profileId' | 'status' | 'generatedThrough' | 'createdAt' | 'updatedAt'>> {
  if (!isValidISODate(input.startDate)) {
    throw new Error('Informe a data de início válida.')
  }
  if (input.endDate !== undefined) {
    if (!isValidISODate(input.endDate)) {
      throw new Error('Informe a data de fim válida ou deixe em branco.')
    }
    if (input.endDate < input.startDate) {
      throw new Error('A data de fim precisa ser depois do início.')
    }
  }
  const clean = await validateTransactionInput(profileId, {
    type: input.type,
    amountCents: input.amountCents,
    date: input.startDate,
    accountId: input.accountId,
    categoryId: input.categoryId,
    description: input.description,
    observation: input.observation,
    tags: input.tags,
    status: 'pending',
  })
  return {
    type: input.type,
    amountCents: clean.amountCents,
    accountId: clean.accountId,
    categoryId: clean.categoryId!,
    description: clean.description,
    observation: clean.observation,
    tags: clean.tags,
    frequency: input.frequency,
    startDate: input.startDate,
    endDate: input.endDate,
  }
}

export async function listRecurrences(
  profileId: string,
): Promise<Recurrence[]> {
  const recurrences = await db.recurrences
    .where('profileId')
    .equals(profileId)
    .toArray()
  return recurrences.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

/**
 * Gera as ocorrências pendentes que faltam (horizonte de 12 meses).
 * Idempotente: `generatedThrough` avança e reabrir o app não duplica;
 * ocorrência excluída não volta. Retorna quantas foram criadas.
 */
export async function ensureRecurringOccurrences(
  profileId: string,
  today: string = todayISO(),
): Promise<number> {
  const recurrences = await listRecurrences(profileId)
  const horizon = generationHorizon(today)
  let created = 0
  for (const recurrence of recurrences) {
    if (recurrence.status !== 'active') continue
    const dates = occurrenceDates(recurrence, horizon)
    const through =
      recurrence.endDate && recurrence.endDate < horizon
        ? recurrence.endDate
        : horizon
    if (dates.length === 0) {
      if (!recurrence.generatedThrough || recurrence.generatedThrough < through) {
        await db.recurrences.put({
          ...recurrence,
          generatedThrough: through,
          updatedAt: nowISO(),
        })
      }
      continue
    }
    const now = nowISO()
    const transactions: Transaction[] = dates.map((date) => ({
      id: newId(),
      profileId,
      type: recurrence.type,
      amountCents: recurrence.amountCents,
      date,
      accountId: recurrence.accountId,
      categoryId: recurrence.categoryId,
      description: recurrence.description,
      observation: recurrence.observation,
      tags: recurrence.tags,
      status: 'pending',
      origin: 'recurring',
      recurrenceId: recurrence.id,
      occurrenceKey: `${recurrence.id}:${date}`,
      createdAt: now,
      updatedAt: now,
    }))
    await db.transaction('rw', db.transactions, db.recurrences, async () => {
      await db.transactions.bulkAdd(transactions)
      await db.recurrences.put({
        ...recurrence,
        generatedThrough: through,
        updatedAt: now,
      })
    })
    created += transactions.length
  }
  return created
}

export async function createRecurrence(
  profileId: string,
  input: RecurrenceInput,
  today: string = todayISO(),
): Promise<Recurrence> {
  await requireProfile(profileId)
  const clean = await validateRecurrenceInput(profileId, input)
  const now = nowISO()
  const recurrence: Recurrence = {
    id: newId(),
    profileId,
    ...clean,
    status: 'active',
    createdAt: now,
    updatedAt: now,
  }
  await db.recurrences.add(recurrence)
  await ensureRecurringOccurrences(profileId, today)
  if (input.firstStatus === 'paid' && input.startDate <= today) {
    const first = await db.transactions
      .where('occurrenceKey')
      .equals(`${recurrence.id}:${input.startDate}`)
      .first()
    if (first) {
      await db.transactions.put({
        ...first,
        status: 'paid',
        updatedAt: nowISO(),
      })
    }
  }
  return (await db.recurrences.get(recurrence.id)) ?? recurrence
}

/**
 * Edita a regra e aplica valor/conta/categoria/descrição às ocorrências
 * pendentes de hoje em diante. Passado pago nunca é mexido.
 */
export async function updateRecurrence(
  profileId: string,
  recurrenceId: string,
  input: RecurrenceInput,
  today: string = todayISO(),
): Promise<Recurrence> {
  const current = await db.recurrences.get(recurrenceId)
  if (!current || current.profileId !== profileId) {
    throw new Error('Recorrência não encontrada neste perfil.')
  }
  const clean = await validateRecurrenceInput(profileId, input)
  const now = nowISO()
  const next: Recurrence = {
    ...current,
    ...clean,
    // Início/frequência novos só valem para geração futura: não recria o
    // passado nem duplica o que já foi gerado.
    generatedThrough:
      clean.startDate !== current.startDate ||
      clean.frequency !== current.frequency
        ? addDaysISO(today, -1) > (current.generatedThrough ?? '')
          ? addDaysISO(today, -1)
          : current.generatedThrough
        : current.generatedThrough,
    updatedAt: now,
  }
  await db.transaction('rw', db.transactions, db.recurrences, async () => {
    await db.recurrences.put(next)
    const occurrences = await db.transactions
      .where('recurrenceId')
      .equals(recurrenceId)
      .toArray()
    for (const tx of occurrences) {
      if (tx.profileId !== profileId) continue
      if (tx.status !== 'pending' || tx.date < today) continue
      await db.transactions.put({
        ...tx,
        type: next.type,
        amountCents: next.amountCents,
        accountId: next.accountId,
        categoryId: next.categoryId,
        description: next.description,
        observation: next.observation,
        tags: next.tags,
        updatedAt: now,
      })
    }
  })
  if (next.status === 'active') {
    await ensureRecurringOccurrences(profileId, today)
  }
  return (await db.recurrences.get(recurrenceId)) ?? next
}

async function removeFuturePending(
  profileId: string,
  recurrenceId: string,
  fromDate: string,
): Promise<number> {
  const occurrences = await db.transactions
    .where('recurrenceId')
    .equals(recurrenceId)
    .toArray()
  const targets = occurrences.filter(
    (tx) =>
      tx.profileId === profileId &&
      tx.status === 'pending' &&
      tx.date >= fromDate,
  )
  await db.transactions.bulkDelete(targets.map((tx) => tx.id))
  return targets.length
}

/**
 * Pausa: para de gerar e remove as ocorrências pendentes futuras.
 * Retomar gera a partir de hoje, sem cobrar os meses pausados.
 */
export async function setRecurrencePaused(
  profileId: string,
  recurrenceId: string,
  paused: boolean,
  today: string = todayISO(),
): Promise<Recurrence> {
  const current = await db.recurrences.get(recurrenceId)
  if (!current || current.profileId !== profileId) {
    throw new Error('Recorrência não encontrada neste perfil.')
  }
  if (current.status === 'ended') {
    throw new Error('Esta recorrência já foi encerrada.')
  }
  const now = nowISO()
  if (paused) {
    await removeFuturePending(profileId, recurrenceId, addDaysISO(today, 1))
    const next = { ...current, status: 'paused' as const, updatedAt: now }
    await db.recurrences.put(next)
    return next
  }
  const yesterday = addDaysISO(today, -1)
  const next: Recurrence = {
    ...current,
    status: 'active',
    generatedThrough:
      current.generatedThrough && current.generatedThrough > yesterday
        ? yesterday
        : current.generatedThrough,
    updatedAt: now,
  }
  await db.recurrences.put(next)
  await ensureRecurringOccurrences(profileId, today)
  return (await db.recurrences.get(recurrenceId)) ?? next
}

/** Encerra: não gera mais e remove pendentes futuras; histórico fica. */
export async function endRecurrence(
  profileId: string,
  recurrenceId: string,
  today: string = todayISO(),
): Promise<Recurrence> {
  const current = await db.recurrences.get(recurrenceId)
  if (!current || current.profileId !== profileId) {
    throw new Error('Recorrência não encontrada neste perfil.')
  }
  await removeFuturePending(profileId, recurrenceId, addDaysISO(today, 1))
  const next = { ...current, status: 'ended' as const, updatedAt: nowISO() }
  await db.recurrences.put(next)
  return next
}

/** Exclui a regra e os pendentes futuros; lançamentos pagos ficam. */
export async function deleteRecurrence(
  profileId: string,
  recurrenceId: string,
  today: string = todayISO(),
): Promise<void> {
  const current = await db.recurrences.get(recurrenceId)
  if (!current || current.profileId !== profileId) {
    throw new Error('Recorrência não encontrada neste perfil.')
  }
  await removeFuturePending(profileId, recurrenceId, today)
  await db.recurrences.delete(recurrenceId)
}

// ------------------------------------------------------------------- metas

export interface GoalInput {
  name: string
  targetCents: number
  deadline?: string
  accountId?: string
  color: string
}

async function validateGoalInput(
  profileId: string,
  input: GoalInput,
): Promise<Omit<Goal, 'id' | 'profileId' | 'status' | 'createdAt' | 'updatedAt'>> {
  const name = input.name.trim()
  if (!name) throw new Error('Informe um nome para a meta.')
  if (!Number.isInteger(input.targetCents) || input.targetCents <= 0) {
    throw new Error('Informe o valor alvo da meta, maior que zero.')
  }
  if (input.deadline !== undefined && !isValidISODate(input.deadline)) {
    throw new Error('Informe um prazo válido ou deixe em branco.')
  }
  if (input.accountId) {
    const account = await db.accounts.get(input.accountId)
    if (!account || account.profileId !== profileId) {
      throw new Error('Conta vinculada não encontrada neste perfil.')
    }
  }
  return {
    name,
    targetCents: input.targetCents,
    deadline: input.deadline,
    accountId: input.accountId,
    color: input.color,
  }
}

export async function listGoals(profileId: string): Promise<Goal[]> {
  const goals = await db.goals.where('profileId').equals(profileId).toArray()
  return goals.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export async function listGoalContributions(
  profileId: string,
): Promise<GoalContribution[]> {
  const contributions = await db.goalContributions
    .where('profileId')
    .equals(profileId)
    .toArray()
  return contributions.sort((a, b) => b.date.localeCompare(a.date))
}

export async function createGoal(
  profileId: string,
  input: GoalInput,
): Promise<Goal> {
  await requireProfile(profileId)
  const clean = await validateGoalInput(profileId, input)
  const now = nowISO()
  const goal: Goal = {
    id: newId(),
    profileId,
    ...clean,
    status: 'active',
    createdAt: now,
    updatedAt: now,
  }
  await db.goals.add(goal)
  return goal
}

export async function updateGoal(
  profileId: string,
  goalId: string,
  input: GoalInput,
): Promise<Goal> {
  const current = await db.goals.get(goalId)
  if (!current || current.profileId !== profileId) {
    throw new Error('Meta não encontrada neste perfil.')
  }
  const clean = await validateGoalInput(profileId, input)
  const next: Goal = {
    ...current,
    ...clean,
    deadline: clean.deadline,
    accountId: clean.accountId,
    updatedAt: nowISO(),
  }
  await db.goals.put(next)
  return next
}

export async function setGoalStatus(
  profileId: string,
  goalId: string,
  status: GoalStatus,
): Promise<Goal> {
  const current = await db.goals.get(goalId)
  if (!current || current.profileId !== profileId) {
    throw new Error('Meta não encontrada neste perfil.')
  }
  const next = { ...current, status, updatedAt: nowISO() }
  await db.goals.put(next)
  return next
}

export interface ContributionInput {
  amountCents: number
  date: string
  /** Conta de onde o dinheiro sai (quando a meta tem conta vinculada). */
  sourceAccountId?: string
  note?: string
}

/**
 * Registra aporte na meta.
 * Regra (documentada na tela): com conta vinculada e conta de origem
 * diferente, o aporte é uma transferência paga origem → conta da meta —
 * move o dinheiro sem virar receita nem despesa. Sem conta vinculada
 * (ou origem igual ao destino), é só registro de progresso e nenhum
 * saldo muda.
 */
export async function addGoalContribution(
  profileId: string,
  goalId: string,
  input: ContributionInput,
): Promise<GoalContribution> {
  const goal = await db.goals.get(goalId)
  if (!goal || goal.profileId !== profileId) {
    throw new Error('Meta não encontrada neste perfil.')
  }
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    throw new Error('Informe o valor do aporte, maior que zero.')
  }
  if (!isValidISODate(input.date)) throw new Error('Informe uma data válida.')
  let transactionId: string | undefined
  const now = nowISO()
  if (
    goal.accountId &&
    input.sourceAccountId &&
    input.sourceAccountId !== goal.accountId
  ) {
    const clean = await validateTransactionInput(profileId, {
      type: 'transfer',
      amountCents: input.amountCents,
      date: input.date,
      accountId: input.sourceAccountId,
      destinationAccountId: goal.accountId,
      description: `Aporte: ${goal.name}`,
      observation: input.note,
      tags: ['meta'],
      status: 'paid',
    })
    const transaction: Transaction = {
      id: newId(),
      profileId,
      ...clean,
      origin: 'manual',
      goalId: goal.id,
      createdAt: now,
      updatedAt: now,
    }
    await db.transactions.add(transaction)
    transactionId = transaction.id
  } else if (input.sourceAccountId) {
    const source = await db.accounts.get(input.sourceAccountId)
    if (!source || source.profileId !== profileId) {
      throw new Error('Conta de origem não encontrada neste perfil.')
    }
  }
  const contribution: GoalContribution = {
    id: newId(),
    profileId,
    goalId,
    amountCents: input.amountCents,
    date: input.date,
    sourceAccountId: input.sourceAccountId,
    transactionId,
    note: input.note?.trim() || undefined,
    createdAt: now,
  }
  await db.goalContributions.add(contribution)
  return contribution
}

/** Remove aporte; se ele criou transferência, ela sai junto. */
export async function deleteGoalContribution(
  profileId: string,
  contributionId: string,
): Promise<void> {
  const contribution = await db.goalContributions.get(contributionId)
  if (!contribution || contribution.profileId !== profileId) {
    throw new Error('Aporte não encontrado neste perfil.')
  }
  await db.transaction(
    'rw',
    db.goalContributions,
    db.transactions,
    async () => {
      await db.goalContributions.delete(contributionId)
      if (contribution.transactionId) {
        const tx = await db.transactions.get(contribution.transactionId)
        if (tx && tx.profileId === profileId) {
          await db.transactions.delete(tx.id)
        }
      }
    },
  )
}

export { normalizeTags }

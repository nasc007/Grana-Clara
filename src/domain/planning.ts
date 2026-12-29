/**
 * Domínio da Etapa 5: parcelas, recorrências e metas.
 *
 * - Parcela: série de lançamentos mensais ligados por `seriesId`, descrição
 *   "nome (i/N)"; a soma fecha o total, com os centavos de resto na última.
 * - Recorrência: regra que gera ocorrências pendentes em horizonte de
 *   12 meses, sem duplicar ao reabrir o app (controle `generatedThrough`).
 * - Meta: alvo + prazo opcional + conta vinculada opcional; aporte com
 *   conta vinculada é transferência (não é receita nem despesa), sem
 *   conta vinculada é só registro de progresso, sem mover dinheiro.
 */

export type RecurrenceFrequency = 'weekly' | 'monthly' | 'yearly'
export type RecurrenceStatus = 'active' | 'paused' | 'ended'

export const FREQUENCY_LABELS: Record<RecurrenceFrequency, string> = {
  weekly: 'Toda semana',
  monthly: 'Todo mês',
  yearly: 'Todo ano',
}

export interface Recurrence {
  id: string
  profileId: string
  type: 'income' | 'expense'
  amountCents: number
  accountId: string
  categoryId: string
  description: string
  observation?: string
  tags: string[]
  frequency: RecurrenceFrequency
  /** Data da primeira ocorrência (AAAA-MM-DD). */
  startDate: string
  /** Última data possível de ocorrência, opcional. */
  endDate?: string
  status: RecurrenceStatus
  /**
   * Ocorrências até esta data já foram geradas (inclusive). É o que torna
   * a geração idempotente: reabrir o app não duplica, e ocorrência
   * excluída pelo usuário não volta.
   */
  generatedThrough?: string
  createdAt: string
  updatedAt: string
}

export type GoalStatus = 'active' | 'completed' | 'archived'

export interface Goal {
  id: string
  profileId: string
  name: string
  targetCents: number
  /** Prazo (AAAA-MM-DD), opcional. */
  deadline?: string
  /** Conta onde o dinheiro da meta fica guardado, opcional. */
  accountId?: string
  color: string
  status: GoalStatus
  createdAt: string
  updatedAt: string
}

export interface GoalContribution {
  id: string
  profileId: string
  goalId: string
  amountCents: number
  date: string
  /** Conta de onde saiu o aporte, quando houve transferência. */
  sourceAccountId?: string
  /** Transferência criada pelo aporte (conta vinculada), se houver. */
  transactionId?: string
  note?: string
  createdAt: string
}

// ------------------------------------------------------------------- datas

function parts(iso: string): [number, number, number] {
  const [y, m, d] = iso.split('-').map(Number)
  return [y, m, d]
}

function isoOf(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = parts(iso)
  return isoOf(new Date(y, m - 1, d + days))
}

/**
 * Soma meses mantendo o dia âncora, com clamp no fim do mês:
 * 31/01 + 1 mês = 28/02; + 2 meses = 31/03 (a âncora não se perde).
 */
export function addMonthsISO(iso: string, months: number): string {
  const [y, m, d] = parts(iso)
  const target = new Date(y, m - 1 + months, 1)
  const lastDay = new Date(
    target.getFullYear(),
    target.getMonth() + 1,
    0,
  ).getDate()
  return isoOf(
    new Date(target.getFullYear(), target.getMonth(), Math.min(d, lastDay)),
  )
}

export function addYearsISO(iso: string, years: number): string {
  return addMonthsISO(iso, years * 12)
}

/** Data da ocorrência `index` (0 = primeira) de uma recorrência. */
export function occurrenceDate(
  startDate: string,
  frequency: RecurrenceFrequency,
  index: number,
): string {
  if (frequency === 'weekly') return addDaysISO(startDate, index * 7)
  if (frequency === 'monthly') return addMonthsISO(startDate, index)
  return addYearsISO(startDate, index)
}

/**
 * Ocorrências de uma recorrência em (afterExclusive, horizonInclusive],
 * respeitando início e fim. Limite de segurança para não gerar infinito.
 */
export function occurrenceDates(
  recurrence: Pick<
    Recurrence,
    'startDate' | 'endDate' | 'frequency' | 'generatedThrough'
  >,
  horizonInclusive: string,
  limit = 600,
): string[] {
  const after = recurrence.generatedThrough
  const dates: string[] = []
  for (let index = 0; index < limit; index++) {
    const date = occurrenceDate(
      recurrence.startDate,
      recurrence.frequency,
      index,
    )
    if (date > horizonInclusive) break
    if (recurrence.endDate && date > recurrence.endDate) break
    if (after && date <= after) continue
    dates.push(date)
  }
  return dates
}

/** Horizonte de geração: 12 meses a partir de hoje. */
export function generationHorizon(today: string): string {
  return addMonthsISO(today, 12)
}

// ---------------------------------------------------------------- parcelas

/**
 * Divide o total em N parcelas: valor igual nas primeiras e os centavos
 * de resto na última, para a soma fechar exatamente o total.
 */
export function splitInstallments(
  totalCents: number,
  count: number,
): number[] {
  if (count < 1) throw new Error('Número de parcelas inválido.')
  const base = Math.floor(totalCents / count)
  const amounts = Array.from({ length: count }, () => base)
  amounts[count - 1] = totalCents - base * (count - 1)
  return amounts
}

/** "TV (3/10)" — descrição da parcela i de N. */
export function installmentDescription(
  baseDescription: string,
  index: number,
  count: number,
): string {
  return `${baseDescription} (${index}/${count})`
}

/** Remove o sufixo " (i/N)" para recuperar a descrição base da série. */
export function stripInstallmentSuffix(description: string): string {
  return description.replace(/\s*\(\d+\/\d+\)\s*$/, '').trim()
}

// ------------------------------------------------------------------- metas

export interface GoalProgress {
  savedCents: number
  remainingCents: number
  /** 0–100, limitado a 100 para a barra. */
  percent: number
  reached: boolean
  /**
   * Ritmo necessário por mês até o prazo (centavos), quando há prazo
   * futuro e ainda falta. Null sem prazo ou meta já alcançada.
   */
  monthlyPaceCents: number | null
  /** Meses restantes até o prazo (mínimo 1 quando há prazo futuro). */
  monthsLeft: number | null
}

export function goalProgress(
  goal: Pick<Goal, 'targetCents' | 'deadline'>,
  contributions: GoalContribution[],
  today: string,
): GoalProgress {
  const savedCents = contributions.reduce(
    (sum, contribution) => sum + contribution.amountCents,
    0,
  )
  const remainingCents = Math.max(0, goal.targetCents - savedCents)
  const percent =
    goal.targetCents > 0
      ? Math.min(100, Math.floor((savedCents / goal.targetCents) * 100))
      : 100
  let monthsLeft: number | null = null
  let monthlyPaceCents: number | null = null
  if (goal.deadline && remainingCents > 0) {
    if (goal.deadline <= today) {
      monthsLeft = 0
      monthlyPaceCents = remainingCents
    } else {
      const [ty, tm, td] = parts(today)
      const [dy, dm, dd] = parts(goal.deadline)
      let months = (dy - ty) * 12 + (dm - tm)
      if (dd > td) months += 1
      monthsLeft = Math.max(1, months)
      monthlyPaceCents = Math.ceil(remainingCents / monthsLeft)
    }
  }
  return {
    savedCents,
    remainingCents,
    percent,
    reached: savedCents >= goal.targetCents,
    monthlyPaceCents,
    monthsLeft,
  }
}

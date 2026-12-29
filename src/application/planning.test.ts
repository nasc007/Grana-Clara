import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../infrastructure/db'
import { createProfile, listCategories } from './profiles'
import {
  createAccount,
  listTransactions,
} from './finance'
import {
  accountBalanceCents,
  periodTotals,
} from '../domain/finance'
import { goalProgress } from '../domain/planning'
import { parseAilosCsv } from '../domain/import'
import { buildPreview, confirmImport } from './imports'
import {
  addGoalContribution,
  createGoal,
  createInstallments,
  createRecurrence,
  deleteGoalContribution,
  deleteSeriesTransaction,
  endRecurrence,
  ensureRecurringOccurrences,
  listGoalContributions,
  listGoals,
  listRecurrences,
  setRecurrencePaused,
  updateRecurrence,
  updateSeriesTransaction,
} from './planning'

beforeEach(async () => {
  await db.transactions.clear()
  await db.accounts.clear()
  await db.categories.clear()
  await db.profiles.clear()
  await db.imports.clear()
  await db.categoryRules.clear()
  await db.recurrences.clear()
  await db.goals.clear()
  await db.goalContributions.clear()
  window.localStorage.clear()
})

async function setup() {
  const profile = await createProfile({ name: 'Pessoa Exemplo' })
  const categories = await listCategories(profile.id)
  const expense = categories.find((c) => c.kind === 'expense')!
  const income = categories.find((c) => c.kind === 'income')!
  const account = await createAccount(profile.id, {
    name: 'Banco Exemplo',
    type: 'checking',
    color: '#8B5CF6',
    icon: 'landmark',
    initialBalanceCents: 100_000,
    initialBalanceDate: '2026-12-01',
  })
  const reserve = await createAccount(profile.id, {
    name: 'Reserva Exemplo',
    type: 'savings',
    color: '#A3E635',
    icon: 'piggy-bank',
    initialBalanceCents: 0,
    initialBalanceDate: '2026-12-01',
  })
  return { profile, expense, income, account, reserve }
}

describe('parcelas', () => {
  it('gera série mensal pendente fechando o total com centavos na última', async () => {
    const { profile, expense, account } = await setup()
    const series = await createInstallments(profile.id, {
      type: 'expense',
      amountCents: 10_000,
      amountMode: 'total',
      count: 3,
      firstDate: '2027-01-31',
      accountId: account.id,
      categoryId: expense.id,
      description: 'TV Exemplo',
      tags: '',
      firstStatus: 'paid',
    })
    expect(series.map((tx) => tx.amountCents)).toEqual([3333, 3333, 3334])
    expect(series.map((tx) => tx.date)).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
    ])
    expect(series.map((tx) => tx.description)).toEqual([
      'TV Exemplo (1/3)',
      'TV Exemplo (2/3)',
      'TV Exemplo (3/3)',
    ])
    expect(series[0].status).toBe('paid')
    expect(series[1].status).toBe('pending')
    // Só a primeira (paga) mexe no saldo.
    const all = await listTransactions(profile.id)
    expect(accountBalanceCents(account, all)).toBe(100_000 - 3333)
  })

  it('valor por parcela multiplica; editar série com escopo', async () => {
    const { profile, expense, account } = await setup()
    const series = await createInstallments(profile.id, {
      type: 'expense',
      amountCents: 5_000,
      amountMode: 'perInstallment',
      count: 4,
      firstDate: '2027-01-10',
      accountId: account.id,
      categoryId: expense.id,
      description: 'Geladeira Exemplo',
      tags: '',
      firstStatus: 'pending',
    })
    const input = {
      type: 'expense' as const,
      amountCents: 6_000,
      date: series[1].date,
      accountId: account.id,
      categoryId: expense.id,
      description: 'Geladeira Exemplo',
      tags: '',
      status: 'pending' as const,
    }
    const { updated } = await updateSeriesTransaction(
      profile.id,
      series[1].id,
      input,
      'fromHere',
    )
    expect(updated).toBe(3)
    const all = (await listTransactions(profile.id)).sort((a, b) =>
      a.date.localeCompare(b.date),
    )
    expect(all.map((tx) => tx.amountCents)).toEqual([5000, 6000, 6000, 6000])
    expect(all[2].description).toBe('Geladeira Exemplo (3/4)')

    const { deleted } = await deleteSeriesTransaction(
      profile.id,
      series[2].id,
      'fromHere',
    )
    expect(deleted).toBe(2)
    expect(await listTransactions(profile.id)).toHaveLength(2)
  })
})

describe('recorrências', () => {
  it('gera 12 meses pendentes e é idempotente ao reabrir', async () => {
    const { profile, expense, account } = await setup()
    await createRecurrence(
      profile.id,
      {
        type: 'expense',
        amountCents: 150_000,
        accountId: account.id,
        categoryId: expense.id,
        description: 'Aluguel Exemplo',
        tags: '',
        frequency: 'monthly',
        startDate: '2027-01-05',
      },
      '2026-12-29',
    )
    const first = await listTransactions(profile.id)
    // 05/01/2027 até 05/12/2027 dentro do horizonte de 12 meses.
    expect(first).toHaveLength(12)
    expect(first.every((tx) => tx.status === 'pending')).toBe(true)
    expect(await ensureRecurringOccurrences(profile.id, '2026-12-29')).toBe(0)
    expect(await ensureRecurringOccurrences(profile.id, '2026-12-30')).toBe(0)
    expect(await listTransactions(profile.id)).toHaveLength(12)
    // Mês seguinte abre mais uma ocorrência, sem duplicar as antigas.
    expect(await ensureRecurringOccurrences(profile.id, '2027-01-29')).toBe(1)
    expect(await listTransactions(profile.id)).toHaveLength(13)
  })

  it('ocorrência excluída não volta; pausar/retomar e encerrar', async () => {
    const { profile, income, account } = await setup()
    const recurrence = await createRecurrence(
      profile.id,
      {
        type: 'income',
        amountCents: 500_000,
        accountId: account.id,
        categoryId: income.id,
        description: 'Salário Exemplo',
        tags: '',
        frequency: 'monthly',
        startDate: '2027-01-05',
        firstStatus: 'pending',
      },
      '2026-12-29',
    )
    const all = await listTransactions(profile.id)
    const february = all.find((tx) => tx.date === '2027-02-05')!
    await deleteSeriesTransaction(profile.id, february.id, 'one')
    expect(await ensureRecurringOccurrences(profile.id, '2026-12-29')).toBe(0)
    expect(
      (await listTransactions(profile.id)).some(
        (tx) => tx.date === '2027-02-05',
      ),
    ).toBe(false)

    await setRecurrencePaused(profile.id, recurrence.id, true, '2027-01-10')
    // Pausar remove pendentes futuras, mantém a de janeiro.
    let remaining = await listTransactions(profile.id)
    expect(remaining.map((tx) => tx.date)).toEqual(['2027-01-05'])
    expect(await ensureRecurringOccurrences(profile.id, '2027-02-01')).toBe(0)

    await setRecurrencePaused(profile.id, recurrence.id, false, '2027-03-01')
    remaining = await listTransactions(profile.id)
    // Retoma de março em diante, sem cobrar fevereiro pausado.
    expect(remaining.some((tx) => tx.date === '2027-02-05')).toBe(false)
    expect(remaining.some((tx) => tx.date === '2027-03-05')).toBe(true)

    await endRecurrence(profile.id, recurrence.id, '2027-03-10')
    remaining = await listTransactions(profile.id)
    expect(remaining.every((tx) => tx.date <= '2027-03-05')).toBe(true)
    expect((await listRecurrences(profile.id))[0].status).toBe('ended')
  })

  it('editar valor futuro não mexe no passado pago', async () => {
    const { profile, expense, account } = await setup()
    const recurrence = await createRecurrence(
      profile.id,
      {
        type: 'expense',
        amountCents: 10_000,
        accountId: account.id,
        categoryId: expense.id,
        description: 'Assinatura Exemplo',
        tags: '',
        frequency: 'monthly',
        startDate: '2026-12-10',
        firstStatus: 'paid',
      },
      '2026-12-29',
    )
    await updateRecurrence(
      profile.id,
      recurrence.id,
      {
        type: 'expense',
        amountCents: 12_000,
        accountId: account.id,
        categoryId: expense.id,
        description: 'Assinatura Exemplo',
        tags: '',
        frequency: 'monthly',
        startDate: '2026-12-10',
      },
      '2026-12-29',
    )
    const all = (await listTransactions(profile.id)).sort((a, b) =>
      a.date.localeCompare(b.date),
    )
    expect(all[0].amountCents).toBe(10_000)
    expect(all[0].status).toBe('paid')
    expect(all[1].amountCents).toBe(12_000)
  })
})

describe('metas', () => {
  it('aporte com conta vinculada é transferência fora de entradas/saídas', async () => {
    const { profile, account, reserve } = await setup()
    const goal = await createGoal(profile.id, {
      name: 'Reserva Exemplo',
      targetCents: 600_000,
      deadline: '2027-06-29',
      accountId: reserve.id,
      color: '#A3E635',
    })
    const contribution = await addGoalContribution(profile.id, goal.id, {
      amountCents: 20_000,
      date: '2026-12-29',
      sourceAccountId: account.id,
    })
    expect(contribution.transactionId).toBeTruthy()
    const all = await listTransactions(profile.id)
    expect(all).toHaveLength(1)
    expect(all[0].type).toBe('transfer')
    const totals = periodTotals(all)
    expect(totals.incomeCents).toBe(0)
    expect(totals.expenseCents).toBe(0)
    expect(accountBalanceCents(account, all)).toBe(80_000)
    expect(accountBalanceCents(reserve, all)).toBe(20_000)

    const progress = goalProgress(
      goal,
      await listGoalContributions(profile.id),
      '2026-12-29',
    )
    expect(progress.savedCents).toBe(20_000)
    expect(progress.remainingCents).toBe(580_000)

    await deleteGoalContribution(profile.id, contribution.id)
    expect(await listTransactions(profile.id)).toHaveLength(0)
    expect(await listGoalContributions(profile.id)).toHaveLength(0)
  })

  it('sem conta vinculada, aporte é só registro e nenhum saldo muda', async () => {
    const { profile, account } = await setup()
    const goal = await createGoal(profile.id, {
      name: 'Viagem Exemplo',
      targetCents: 300_000,
      color: '#38BDF8',
    })
    const contribution = await addGoalContribution(profile.id, goal.id, {
      amountCents: 50_000,
      date: '2026-12-29',
      sourceAccountId: account.id,
    })
    expect(contribution.transactionId).toBeUndefined()
    expect(await listTransactions(profile.id)).toHaveLength(0)
    expect((await listGoals(profile.id))[0].name).toBe('Viagem Exemplo')
  })
})

describe('importação × previsto da Etapa 5', () => {
  const CSV = `Conta;12345678
Titulares;
PESSOA EXEMPLO (***.000.000-**)
Saldo;850,00;Limite;2000

Data do Extrato;10/01/2027 00:00:00;Saldo;850,00
ID;Titulo;Valor;Tipo;Data;Documento;Protocolo;TipoComprovante;TipoTransacao;ComprovantePix;DataTransacao
;CARTAO DEBITO - LOJA EXEMPLO;150,00;Debito;10/01/2027 00:00:00;999888777;;1;0;False;2027-01-10 10:15:00
`

  it('parcela pendente que aparece no extrato cai como duvidoso e mescla sem duplicar', async () => {
    const { profile, expense, account } = await setup()
    await createInstallments(profile.id, {
      type: 'expense',
      amountCents: 30_000,
      amountMode: 'total',
      count: 2,
      firstDate: '2027-01-10',
      accountId: account.id,
      categoryId: expense.id,
      description: 'Loja Exemplo',
      tags: '',
      firstStatus: 'pending',
    })
    const statement = parseAilosCsv(CSV)
    const preview = await buildPreview(profile.id, account.id, statement)
    expect(preview.doubtfulCount).toBe(1)
    expect(preview.newCount).toBe(0)

    const result = await confirmImport(profile.id, 'extrato.csv', preview)
    expect(result.mergedCount).toBe(1)
    expect(result.createdCount).toBe(0)
    const all = (await listTransactions(profile.id)).sort((a, b) =>
      a.date.localeCompare(b.date),
    )
    expect(all).toHaveLength(2)
    // Mesclada vira paga com identidade do banco; a próxima segue pendente.
    expect(all[0].status).toBe('paid')
    expect(all[0].fingerprint).toBeTruthy()
    expect(all[0].description).toBe('Loja Exemplo (1/2)')
    expect(all[1].status).toBe('pending')
    expect(accountBalanceCents(account, all)).toBe(100_000 - 15_000)

    // Reimportar: duplicado, nada entra.
    const preview2 = await buildPreview(profile.id, account.id, statement)
    expect(preview2.duplicateCount).toBe(1)
    expect(preview2.doubtfulCount).toBe(0)
  })
})

describe('separação por perfil', () => {
  it('recorrência, meta e parcelas de um perfil não vazam para outro', async () => {
    const { profile, expense, account, reserve } = await setup()
    const other = await createProfile({ name: 'Outra Pessoa' })
    await createRecurrence(
      profile.id,
      {
        type: 'expense',
        amountCents: 10_000,
        accountId: account.id,
        categoryId: expense.id,
        description: 'Assinatura Exemplo',
        tags: '',
        frequency: 'monthly',
        startDate: '2027-01-05',
      },
      '2026-12-29',
    )
    await createGoal(profile.id, {
      name: 'Meta Exemplo',
      targetCents: 100_000,
      accountId: reserve.id,
      color: '#A3E635',
    })
    expect(await listRecurrences(other.id)).toHaveLength(0)
    expect(await listGoals(other.id)).toHaveLength(0)
    expect(await listTransactions(other.id)).toHaveLength(0)
    expect(await ensureRecurringOccurrences(other.id, '2026-12-29')).toBe(0)
    await expect(
      addGoalContribution(other.id, (await listGoals(profile.id))[0].id, {
        amountCents: 1_000,
        date: '2026-12-29',
      }),
    ).rejects.toThrow()
  })
})

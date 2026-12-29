import { describe, expect, it } from 'vitest'
import { financialMonthOf, type Account, type Transaction } from './finance'
import type { Category } from './profile'
import {
  accountTotals,
  buildReportData,
  categoryTotals,
  compareWithPrevious,
  cumulativeByDay,
  largestExpenses,
  monthlyEvolution,
  pendingByDueDate,
  rangeOfMonth,
  reportRange,
  reportSummary,
  reportToCsv,
  reportToHtml,
} from './reports'

function tx(partial: Partial<Transaction>): Transaction {
  return {
    id: Math.random().toString(36),
    profileId: 'perfil-1',
    type: 'expense',
    amountCents: 1_000,
    date: '2026-12-10',
    accountId: 'conta-1',
    categoryId: 'cat-mercado',
    description: 'Exemplo fictício',
    tags: [],
    status: 'paid',
    origin: 'manual',
    createdAt: '2026-12-10T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
    ...partial,
  }
}

const categories: Category[] = [
  { id: 'cat-mercado', profileId: 'perfil-1', name: 'Alimentação (mercado)', kind: 'expense', color: '#A3E635', archived: false, createdAt: '' },
  { id: 'cat-casa', profileId: 'perfil-1', name: 'Moradia', kind: 'expense', color: '#8B5CF6', archived: false, createdAt: '' },
  { id: 'cat-salario', profileId: 'perfil-1', name: 'Salário', kind: 'income', color: '#A3E635', archived: false, createdAt: '' },
]

const accounts: Account[] = [
  {
    id: 'conta-1', profileId: 'perfil-1', name: 'Corrente exemplo', type: 'checking',
    color: '#8B5CF6', icon: 'landmark', initialBalanceCents: 0,
    initialBalanceDate: '2026-12-01', archived: false, createdAt: '', updatedAt: '',
  },
  {
    id: 'conta-2', profileId: 'perfil-1', name: 'Reserva exemplo', type: 'savings',
    color: '#A3E635', icon: 'piggy-bank', initialBalanceCents: 0,
    initialBalanceDate: '2026-12-01', archived: false, createdAt: '', updatedAt: '',
  },
]

describe('totais por categoria', () => {
  it('soma só pagos do tipo, ordena e calcula percentual', () => {
    const result = categoryTotals(
      [
        tx({ amountCents: 30_000 }),
        tx({ amountCents: 10_000 }),
        tx({ amountCents: 60_000, categoryId: 'cat-casa' }),
        tx({ amountCents: 99_900, status: 'pending' }),
        tx({ type: 'income', amountCents: 500_000, categoryId: 'cat-salario' }),
        tx({ type: 'transfer', amountCents: 20_000, categoryId: undefined, destinationAccountId: 'conta-2' }),
      ],
      categories,
      'expense',
    )
    expect(result.map((item) => item.name)).toEqual([
      'Moradia',
      'Alimentação (mercado)',
    ])
    expect(result[0].totalCents).toBe(60_000)
    expect(result[0].percent).toBeCloseTo(60)
    expect(result[1].count).toBe(2)
  })

  it('categoria desconhecida vira "Sem categoria"', () => {
    const result = categoryTotals(
      [tx({ categoryId: 'sumiu' })],
      categories,
      'expense',
    )
    expect(result[0].name).toBe('Sem categoria')
  })
})

describe('totais por conta', () => {
  it('transferência aparece separada e fora do resultado', () => {
    const result = accountTotals(
      [
        tx({ type: 'income', amountCents: 100_000, categoryId: 'cat-salario' }),
        tx({ amountCents: 40_000 }),
        tx({ type: 'transfer', amountCents: 25_000, categoryId: undefined, destinationAccountId: 'conta-2' }),
        tx({ amountCents: 7_000, status: 'pending' }),
      ],
      accounts,
    )
    const corrente = result.find((item) => item.accountId === 'conta-1')!
    const reserva = result.find((item) => item.accountId === 'conta-2')!
    expect(corrente.resultCents).toBe(60_000)
    expect(corrente.transferOutCents).toBe(25_000)
    expect(reserva.transferInCents).toBe(25_000)
    expect(reserva.resultCents).toBe(0)
  })
})

describe('comparação com o mês anterior', () => {
  it('calcula deltas e percentuais; anterior zero vira null', () => {
    const comparison = compareWithPrevious(
      [
        tx({ type: 'income', amountCents: 110_000, categoryId: 'cat-salario' }),
        tx({ amountCents: 50_000 }),
      ],
      [
        tx({ type: 'income', amountCents: 100_000, categoryId: 'cat-salario' }),
        tx({ amountCents: 40_000 }),
      ],
    )
    expect(comparison.incomeDeltaCents).toBe(10_000)
    expect(comparison.incomePercent).toBeCloseTo(10)
    expect(comparison.expensePercent).toBeCloseTo(25)
    expect(comparison.resultDeltaCents).toBe(0)

    const semAnterior = compareWithPrevious([tx({ amountCents: 1_000 })], [])
    expect(semAnterior.expensePercent).toBeNull()
  })
})

describe('evolução acumulada no mês', () => {
  it('acumula dia a dia só pagos, sem transferência', () => {
    const month = financialMonthOf('2026-12-15', 1)
    const points = cumulativeByDay(
      [
        tx({ type: 'income', amountCents: 100_000, date: '2026-12-02', categoryId: 'cat-salario' }),
        tx({ amountCents: 30_000, date: '2026-12-02' }),
        tx({ amountCents: 20_000, date: '2026-12-05' }),
        tx({ amountCents: 99_900, date: '2026-12-05', status: 'pending' }),
        tx({ type: 'transfer', amountCents: 10_000, date: '2026-12-05', categoryId: undefined, destinationAccountId: 'conta-2' }),
        tx({ amountCents: 5_000, date: '2026-11-30' }),
      ],
      month,
    )
    expect(points).toHaveLength(31)
    expect(points[0]).toMatchObject({ date: '2026-12-01', resultCents: 0 })
    expect(points[1]).toMatchObject({
      date: '2026-12-02',
      incomeCents: 100_000,
      expenseCents: 30_000,
      resultCents: 70_000,
    })
    expect(points[4].expenseCents).toBe(50_000)
    expect(points[30].resultCents).toBe(50_000)
  })
})

describe('períodos do relatório', () => {
  it('trimestre e ano cobrem meses financeiros terminando na âncora', () => {
    const anchor = financialMonthOf('2026-12-15', 5)
    expect(reportRange('month', anchor, 5)).toMatchObject({
      start: '2026-12-05',
      endExclusive: '2027-01-05',
    })
    expect(reportRange('quarter', anchor, 5)).toMatchObject({
      start: '2026-10-05',
      endExclusive: '2027-01-05',
    })
    expect(reportRange('year', anchor, 5)).toMatchObject({
      start: '2026-01-05',
      endExclusive: '2027-01-05',
    })
  })

  it('personalizado aceita fim inclusive e datas invertidas', () => {
    const anchor = financialMonthOf('2026-12-15', 1)
    expect(
      reportRange('custom', anchor, 1, { start: '2026-12-20', end: '2026-12-10' }),
    ).toMatchObject({ start: '2026-12-10', endExclusive: '2026-12-21' })
  })

  it('média diária usa dias decorridos em período em andamento', () => {
    const month = financialMonthOf('2026-12-15', 1)
    const summary = reportSummary(
      [tx({ amountCents: 15_000, date: '2026-12-03' })],
      rangeOfMonth(month),
      '2026-12-15',
    )
    expect(summary.daysCounted).toBe(15)
    expect(summary.dailyAverageExpenseCents).toBe(1_000)
  })
})

describe('evolução mensal e maiores despesas', () => {
  it('monta 6 meses financeiros até a âncora', () => {
    const anchor = financialMonthOf('2026-12-15', 1)
    const points = monthlyEvolution(
      [
        tx({ amountCents: 10_000, date: '2026-12-10' }),
        tx({ type: 'income', amountCents: 50_000, date: '2026-11-10', categoryId: 'cat-salario' }),
      ],
      anchor,
      1,
    )
    expect(points).toHaveLength(6)
    expect(points[5].expenseCents).toBe(10_000)
    expect(points[4].incomeCents).toBe(50_000)
  })

  it('maiores despesas só pagas, ordenadas, com limite', () => {
    const result = largestExpenses(
      [
        tx({ amountCents: 5_000, description: 'menor' }),
        tx({ amountCents: 90_000, description: 'maior' }),
        tx({ amountCents: 99_900, status: 'pending', description: 'pendente' }),
        tx({ type: 'income', amountCents: 99_900, description: 'receita' }),
      ],
      2,
    )
    expect(result.map((item) => item.description)).toEqual(['maior', 'menor'])
  })

  it('pendentes ordenados por vencimento', () => {
    const result = pendingByDueDate([
      tx({ status: 'pending', date: '2026-12-20', description: 'depois' }),
      tx({ status: 'pending', date: '2026-12-05', description: 'antes' }),
      tx({ status: 'paid', date: '2026-12-01', description: 'pago' }),
    ])
    expect(result.map((item) => item.description)).toEqual(['antes', 'depois'])
  })
})

describe('exportação', () => {
  const month = financialMonthOf('2026-12-15', 1)
  const report = buildReportData({
    profileName: 'Perfil <exemplo>',
    range: rangeOfMonth(month),
    transactions: [
      tx({ type: 'income', amountCents: 300_000, categoryId: 'cat-salario', description: 'Salário exemplo' }),
      tx({ amountCents: 45_678, description: 'Mercado; exemplo' }),
      tx({ amountCents: 10_000, status: 'pending', description: 'Conta a pagar' }),
      tx({ amountCents: 77_700, date: '2026-11-10', description: 'Fora do período' }),
    ],
    categories,
    accounts,
    today: '2026-12-31',
  })

  it('CSV traz resumo, categorias e lançamentos com sinal', () => {
    const csv = reportToCsv(report)
    expect(csv).toContain('Entradas (pagas);3000,00')
    expect(csv).toContain('Saídas (pagas);456,78')
    expect(csv).toContain('Alimentação (mercado);456,78;100,0;1')
    expect(csv).toContain('"Mercado; exemplo"')
    expect(csv).toContain('-456,78')
    expect(csv).not.toContain('Fora do período')
  })

  it('HTML do PDF escapa texto e traz os totais', () => {
    const html = reportToHtml(report)
    expect(html).toContain('Perfil &lt;exemplo&gt;')
    expect(html).toContain('R$')
    expect(html).toContain('3.000,00')
    expect(html).toContain('Maiores despesas')
    expect(html).not.toContain('Fora do período')
  })
})

import { describe, expect, it } from 'vitest'
import {
  accountBalanceCents,
  centsToInput,
  financialMonthOf,
  normalizeTags,
  parseMoneyToCents,
  periodTotals,
  shiftFinancialMonth,
  totalBalanceCents,
  type Account,
  type Transaction,
} from './finance'

function account(partial: Partial<Account>): Account {
  return {
    id: 'conta-1',
    profileId: 'perfil-1',
    name: 'Conta exemplo',
    type: 'checking',
    color: '#8B5CF6',
    icon: 'landmark',
    initialBalanceCents: 100_000,
    initialBalanceDate: '2026-12-01',
    archived: false,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...partial,
  }
}

function tx(partial: Partial<Transaction>): Transaction {
  return {
    id: Math.random().toString(36),
    profileId: 'perfil-1',
    type: 'expense',
    amountCents: 1_000,
    date: '2026-12-10',
    accountId: 'conta-1',
    description: 'Exemplo fictício',
    tags: [],
    status: 'paid',
    origin: 'manual',
    createdAt: '2026-12-10T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
    ...partial,
  }
}

describe('dinheiro digitado', () => {
  it('converte formatos brasileiros para centavos', () => {
    expect(parseMoneyToCents('1.234,56')).toBe(123_456)
    expect(parseMoneyToCents('50')).toBe(5_000)
    expect(parseMoneyToCents('R$ 12,5')).toBe(1_250)
    expect(parseMoneyToCents('1234.56')).toBe(123_456)
    expect(parseMoneyToCents('1.234')).toBe(123_400)
    expect(parseMoneyToCents('-200,00')).toBe(-20_000)
    expect(parseMoneyToCents('-1.234,56')).toBe(-123_456)
    expect(parseMoneyToCents('-R$ 200,00')).toBe(-20_000)
    expect(parseMoneyToCents('R$ -200,00')).toBe(-20_000)
    expect(parseMoneyToCents('abc')).toBeNull()
    expect(parseMoneyToCents('')).toBeNull()
  })

  it('volta centavos para texto editável', () => {
    expect(centsToInput(123_456)).toBe('1.234,56')
    expect(centsToInput(-5_000)).toBe('-50,00')
  })

  it('normaliza tags sem repetir', () => {
    expect(normalizeTags('Viagem, trabalho, viagem, #casa')).toEqual([
      'viagem',
      'trabalho',
      'casa',
    ])
  })
})

describe('saldo da conta', () => {
  it('soma receitas, subtrai despesas pagas e ignora pendentes', () => {
    const conta = account({})
    const transactions = [
      tx({ type: 'income', amountCents: 50_000 }),
      tx({ type: 'expense', amountCents: 12_345 }),
      tx({ type: 'expense', amountCents: 99_999, status: 'pending' }),
    ]
    expect(accountBalanceCents(conta, transactions)).toBe(137_655)
  })

  it('não conta lançamento anterior à data do saldo inicial', () => {
    const conta = account({ initialBalanceDate: '2026-12-15' })
    const transactions = [
      tx({ type: 'expense', amountCents: 10_000, date: '2026-12-14' }),
      tx({ type: 'expense', amountCents: 3_000, date: '2026-12-15' }),
    ]
    expect(accountBalanceCents(conta, transactions)).toBe(97_000)
  })

  it('transferência move entre contas sem alterar o total do perfil', () => {
    const origem = account({ id: 'a', initialBalanceCents: 80_000 })
    const destino = account({ id: 'b', initialBalanceCents: 20_000 })
    const transfer = tx({
      type: 'transfer',
      amountCents: 30_000,
      accountId: 'a',
      destinationAccountId: 'b',
    })
    expect(accountBalanceCents(origem, [transfer])).toBe(50_000)
    expect(accountBalanceCents(destino, [transfer])).toBe(50_000)
    expect(totalBalanceCents([origem, destino], [transfer])).toBe(100_000)
    expect(totalBalanceCents([origem, destino], [])).toBe(100_000)
  })

  it('saldo inicial negativo reflete na conta e no total', () => {
    const negativa = account({ id: 'a', initialBalanceCents: -123_456 })
    const positiva = account({ id: 'b', initialBalanceCents: 100_000 })
    expect(accountBalanceCents(negativa, [])).toBe(-123_456)
    expect(totalBalanceCents([negativa, positiva], [])).toBe(-23_456)
    // Despesa paga aprofunda o negativo; receita pode virar o sinal.
    const despesa = tx({ accountId: 'a', amountCents: 10_000 })
    expect(accountBalanceCents(negativa, [despesa])).toBe(-133_456)
  })

  it('conta arquivada fica fora do saldo total', () => {
    const ativa = account({ id: 'a', initialBalanceCents: 10_000 })
    const arquivada = account({
      id: 'b',
      initialBalanceCents: 90_000,
      archived: true,
    })
    expect(totalBalanceCents([ativa, arquivada], [])).toBe(10_000)
  })

  it('totais do período separam pendentes e excluem transferência', () => {
    const totals = periodTotals([
      tx({ type: 'income', amountCents: 100_000 }),
      tx({ type: 'expense', amountCents: 40_000 }),
      tx({ type: 'expense', amountCents: 5_000, status: 'pending' }),
      tx({
        type: 'transfer',
        amountCents: 70_000,
        destinationAccountId: 'b',
      }),
    ])
    expect(totals.incomeCents).toBe(100_000)
    expect(totals.expenseCents).toBe(40_000)
    expect(totals.resultCents).toBe(60_000)
    expect(totals.pendingExpenseCents).toBe(5_000)
  })
})

describe('mês financeiro', () => {
  it('com início no dia 1 é o mês do calendário', () => {
    const month = financialMonthOf('2026-12-29', 1)
    expect(month.start).toBe('2026-12-01')
    expect(month.endExclusive).toBe('2027-01-01')
  })

  it('com início no dia do salário, antes do dia ainda é o mês anterior', () => {
    const before = financialMonthOf('2027-01-04', 5)
    expect(before.start).toBe('2026-12-05')
    expect(before.endExclusive).toBe('2027-01-05')

    const after = financialMonthOf('2027-01-05', 5)
    expect(after.start).toBe('2027-01-05')
    expect(after.endExclusive).toBe('2027-02-05')
  })

  it('navega para o mês anterior e seguinte', () => {
    const current = financialMonthOf('2026-12-29', 10)
    expect(current.start).toBe('2026-12-10')
    expect(shiftFinancialMonth(current, 10, -1).start).toBe('2026-11-10')
    expect(shiftFinancialMonth(current, 10, 1).start).toBe('2027-01-10')
  })
})

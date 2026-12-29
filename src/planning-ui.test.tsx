import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { db } from './infrastructure/db'
import { createProfile, listCategories } from './application/profiles'
import { createAccount, listTransactions } from './application/finance'
import {
  addGoalContribution,
  createGoal,
  createInstallments,
  createRecurrence,
  listGoalContributions,
  listGoals,
  listRecurrences,
} from './application/planning'
import { GoalsSection, RecurrencesSection } from './planning-ui'
import { TransactionFormSheet, type FinanceData } from './finance-ui'

afterEach(() => cleanup())

beforeEach(async () => {
  await db.transactions.clear()
  await db.accounts.clear()
  await db.categories.clear()
  await db.profiles.clear()
  await db.recurrences.clear()
  await db.goals.clear()
  await db.goalContributions.clear()
  window.localStorage.clear()
})

async function setupData(): Promise<{
  profile: Awaited<ReturnType<typeof createProfile>>
  data: FinanceData
  expenseId: string
  accountId: string
}> {
  const profile = await createProfile({ name: 'Pessoa Exemplo' })
  const categories = await listCategories(profile.id)
  const expense = categories.find((c) => c.kind === 'expense')!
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
  await createRecurrence(profile.id, {
    type: 'expense',
    amountCents: 150_000,
    accountId: account.id,
    categoryId: expense.id,
    description: 'Aluguel Exemplo',
    tags: '',
    frequency: 'monthly',
    startDate: '2027-01-05',
  })
  const goal = await createGoal(profile.id, {
    name: 'Reserva de emergência',
    targetCents: 600_000,
    accountId: reserve.id,
    color: '#A3E635',
  })
  await addGoalContribution(profile.id, goal.id, {
    amountCents: 150_000,
    date: '2026-12-29',
    sourceAccountId: account.id,
  })
  const data: FinanceData = {
    accounts: [account, reserve],
    transactions: await listTransactions(profile.id),
    categories,
    recurrences: await listRecurrences(profile.id),
    goals: await listGoals(profile.id),
    goalContributions: await listGoalContributions(profile.id),
  }
  return { profile, data, expenseId: expense.id, accountId: account.id }
}

describe('tela de recorrências e metas', () => {
  it('mostra recorrência com próxima data e meta com progresso', async () => {
    const { profile, data } = await setupData()
    render(
      <>
        <RecurrencesSection
          profile={profile}
          data={data}
          onChanged={vi.fn(async () => {})}
        />
        <GoalsSection
          profile={profile}
          data={data}
          onChanged={vi.fn(async () => {})}
        />
      </>,
    )
    expect(screen.getByText('Aluguel Exemplo')).toBeTruthy()
    expect(screen.getByText(/Todo mês/)).toBeTruthy()
    expect(screen.getByText('Reserva de emergência')).toBeTruthy()
    expect(screen.getByText('25%')).toBeTruthy()
    expect(screen.getByText(/Faltam/)).toBeTruthy()
    expect(
      screen.getByRole('progressbar', { name: /Progresso de Reserva/ }),
    ).toBeTruthy()
  })

  it('formulário de lançamento oferece parcelado com prévia e salva a série', async () => {
    const { profile, data } = await setupData()
    const onSaved = vi.fn(async () => {})
    const onClose = vi.fn()
    render(
      <TransactionFormSheet
        profile={profile}
        data={data}
        onClose={onClose}
        onSaved={onSaved}
      />,
    )
    fireEvent.change(screen.getByLabelText('Valor em reais'), {
      target: { value: '300,00' },
    })
    fireEvent.click(screen.getByRole('radio', { name: 'Parcelado' }))
    fireEvent.change(screen.getByLabelText('Número de parcelas'), {
      target: { value: '3' },
    })
    expect(screen.getByText(/3x de/)).toBeTruthy()
    // Escolhe a primeira categoria de despesa.
    const categoryButtons = screen
      .getAllByRole('button')
      .filter((button) => button.getAttribute('aria-pressed') === 'false')
    fireEvent.click(categoryButtons[0])
    fireEvent.click(screen.getByRole('button', { name: /Salvar 3 parcelas/ }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    const series = (await listTransactions(profile.id)).filter(
      (tx) => tx.seriesId,
    )
    expect(series).toHaveLength(3)
    expect(series.reduce((sum, tx) => sum + tx.amountCents, 0)).toBe(30_000)
  })

  it('editar parcela pergunta o escopo da série', async () => {
    const { profile, data, expenseId, accountId } = await setupData()
    const series = await createInstallments(profile.id, {
      type: 'expense',
      amountCents: 30_000,
      amountMode: 'total',
      count: 3,
      firstDate: '2027-01-10',
      accountId,
      categoryId: expenseId,
      description: 'TV Exemplo',
      tags: '',
      firstStatus: 'pending',
    })
    render(
      <TransactionFormSheet
        profile={profile}
        data={data}
        initial={series[1]}
        onClose={vi.fn()}
        onSaved={vi.fn(async () => {})}
      />,
    )
    expect(screen.getByText(/Parcela 2 de 3/)).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Só esta' })).toBeTruthy()
    expect(
      screen.getByRole('radio', { name: 'Esta e as próximas' }),
    ).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Todas' })).toBeTruthy()
  })
})

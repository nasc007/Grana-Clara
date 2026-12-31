import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  financialMonthOf,
  todayISO,
  type Account,
  type Transaction,
} from './domain/finance'
import type { Category, Profile } from './domain/profile'
import type { FinanceData } from './finance-ui'
import { Dashboard, ReportsScreen } from './reports-ui'

const profile: Profile = {
  id: 'perfil-1',
  name: 'Pessoa Exemplo',
  avatarColor: '#A3E635',
  currency: 'BRL',
  monthStartDay: 1,
  theme: 'auto',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const accounts: Account[] = [
  {
    id: 'conta-1', profileId: 'perfil-1', name: 'Corrente exemplo',
    type: 'checking', color: '#8B5CF6', icon: 'landmark',
    initialBalanceCents: 10_000, initialBalanceDate: '2020-01-01',
    archived: false, createdAt: '', updatedAt: '',
  },
  {
    id: 'cartao-1', profileId: 'perfil-1', name: 'Cartão exemplo',
    type: 'credit_card', color: '#FB7185', icon: 'credit-card',
    initialBalanceCents: 0, initialBalanceDate: '2020-01-01',
    archived: false, createdAt: '', updatedAt: '',
  },
]

const categories: Category[] = [
  {
    id: 'cat-alimentacao', profileId: 'perfil-1', name: 'Alimentação',
    kind: 'expense', color: '#A3E635', archived: false, createdAt: '',
  },
  {
    id: 'cat-salario', profileId: 'perfil-1', name: 'Salário',
    kind: 'income', color: '#38BDF8', archived: false, createdAt: '',
  },
]

function tx(partial: Partial<Transaction>): Transaction {
  return {
    id: Math.random().toString(36),
    profileId: 'perfil-1',
    type: 'expense',
    amountCents: 1_000,
    date: todayISO(),
    accountId: 'conta-1',
    categoryId: 'cat-alimentacao',
    description: 'Exemplo fictício',
    tags: [],
    status: 'paid',
    origin: 'manual',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...partial,
  }
}

const transactions: Transaction[] = [
  tx({
    id: 'salario', type: 'income', amountCents: 100_000,
    categoryId: 'cat-salario', description: 'Salário exemplo',
  }),
  tx({
    id: 'mercado', amountCents: 68_700, accountId: 'cartao-1',
    description: 'Mercado exemplo',
  }),
]

function dataWithGoals(): FinanceData {
  return {
    accounts,
    categories,
    transactions,
    goals: [
      {
        id: 'meta-1', profileId: 'perfil-1', name: 'Reserva exemplo',
        targetCents: 200_000, color: '#A3E635', status: 'active',
        createdAt: '', updatedAt: '',
      },
    ],
    goalContributions: [
      {
        id: 'aporte-1', profileId: 'perfil-1', goalId: 'meta-1',
        amountCents: 50_000, date: todayISO(), createdAt: '',
      },
    ],
  }
}

function renderDashboard(
  data: FinanceData,
  callbacks: Partial<{
    onShiftMonth: (delta: number) => void
    onNewTransaction: (type?: 'income' | 'expense') => void
    onSeeTransactions: (filter?: {
      search?: string
      categoryId?: string
    }) => void
    onManagePlanning: () => void
  }> = {},
) {
  return render(
    <Dashboard
      profile={profile}
      data={data}
      month={financialMonthOf(todayISO(), 1)}
      onShiftMonth={callbacks.onShiftMonth ?? (() => {})}
      onNewTransaction={callbacks.onNewTransaction ?? (() => {})}
      onManageAccounts={() => {}}
      onSeeTransactions={callbacks.onSeeTransactions ?? (() => {})}
      onSeeReports={() => {}}
      onEditTransaction={() => {}}
      onManagePlanning={callbacks.onManagePlanning ?? (() => {})}
    />,
  )
}

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(() => cleanup())

describe('nova tela inicial', () => {
  it('cartão do mês simplificado: só entradas, saldo, % consumido e despesas', () => {
    renderDashboard(dataWithGoals())
    const month = financialMonthOf(todayISO(), 1)
    const card = within(
      screen.getByRole('region', { name: `Resumo de ${month.label}` }),
    )
    expect(card.getByText('Entradas do mês')).toBeTruthy()
    expect(card.getByText('Saldo total das contas hoje')).toBeTruthy()
    expect(card.getByText('68,7% consumido')).toBeTruthy()
    expect(card.getByText('Despesas do mês')).toBeTruthy()
    // Detalhe não mora mais no cartão principal.
    expect(card.queryByText('Saldo no começo do mês')).toBeNull()
    expect(card.queryByText('Resultado do mês')).toBeNull()
    expect(card.queryByText('= Saldo no fim do mês')).toBeNull()
    expect(card.queryByText(/vs\. mês anterior/)).toBeNull()
    expect(card.queryByText(/Projeção de/)).toBeNull()
  })

  it('detalhes removidos do cartão continuam abaixo, sem perder informação', () => {
    renderDashboard({
      ...dataWithGoals(),
      transactions: [
        ...transactions,
        tx({
          id: 'pendente',
          amountCents: 12_000,
          status: 'pending',
          description: 'Conta a pagar exemplo',
        }),
      ],
    })
    const month = financialMonthOf(todayISO(), 1)
    const details = within(
      screen.getByRole('region', { name: `Detalhes de ${month.label}` }),
    )
    expect(details.getByText('Saldo no começo do mês')).toBeTruthy()
    expect(details.getByText('Resultado do mês')).toBeTruthy()
    expect(details.getByText('= Saldo no fim do mês')).toBeTruthy()
    expect(details.getByText('Comparação com o mês anterior')).toBeTruthy()
    expect(details.getAllByText(/vs\. mês anterior/).length).toBe(2)
    expect(details.getByText(/Projeção de/)).toBeTruthy()
    expect(details.getByText(/contas ativas/)).toBeTruthy()
  })

  it('sem entradas não inventa % consumido', () => {
    renderDashboard({
      accounts,
      categories,
      transactions: [transactions[1]],
    })
    expect(
      screen.getByText('Sem entradas pagas neste mês — sem % consumido'),
    ).toBeTruthy()
  })

  it('olho oculta valores e a preferência fica lembrada', () => {
    const first = renderDashboard(dataWithGoals())
    expect(screen.getAllByText(/R\$\s*413,00/).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar valores' }))
    expect(screen.getAllByText('R$ ••••').length).toBeGreaterThan(0)
    // O olho mascara também a seção de detalhes abaixo do cartão.
    const month = financialMonthOf(todayISO(), 1)
    const details = within(
      screen.getByRole('region', { name: `Detalhes de ${month.label}` }),
    )
    expect(details.getAllByText('R$ ••••').length).toBeGreaterThan(0)
    expect(details.queryByText(/R\$\s*100,00/)).toBeNull()
    expect(
      window.localStorage.getItem('grana-clara:ocultar-valores:perfil-1'),
    ).toBe('1')
    first.unmount()
    renderDashboard(dataWithGoals())
    expect(screen.getByRole('button', { name: 'Mostrar valores' })).toBeTruthy()
    expect(screen.getAllByText('R$ ••••').length).toBeGreaterThan(0)
  })

  it('navegação de mês pelas setas', () => {
    const onShiftMonth = vi.fn()
    renderDashboard(dataWithGoals(), { onShiftMonth })
    fireEvent.click(screen.getByRole('button', { name: 'Mês anterior' }))
    fireEvent.click(screen.getByRole('button', { name: 'Próximo mês' }))
    expect(onShiftMonth.mock.calls).toEqual([[-1], [1]])
  })

  it('cofrinhos soma metas ativas; sem metas convida a criar', () => {
    const onManagePlanning = vi.fn()
    const withGoals = renderDashboard(dataWithGoals(), { onManagePlanning })
    expect(screen.getByText('Guardado nos cofrinhos')).toBeTruthy()
    expect(screen.getByText('1 cofrinho ›')).toBeTruthy()
    expect(screen.getAllByText(/R\$\s*500,00/).length).toBeGreaterThan(0)
    fireEvent.click(
      screen.getByRole('button', { name: /Cofrinhos:.*guardados/ }),
    )
    expect(onManagePlanning).toHaveBeenCalled()
    withGoals.unmount()

    renderDashboard({ accounts, categories, transactions })
    expect(
      screen.getByText('Crie sua primeira meta e guarde para o que importa.'),
    ).toBeTruthy()
  })

  it('ações rápidas abrem despesa, entrada e metas', () => {
    const onNewTransaction = vi.fn()
    const onManagePlanning = vi.fn()
    const onSeeTransactions = vi.fn()
    renderDashboard(dataWithGoals(), {
      onNewTransaction,
      onManagePlanning,
      onSeeTransactions,
    })
    fireEvent.click(screen.getByRole('button', { name: /Nova despesa/ }))
    fireEvent.click(screen.getByRole('button', { name: /Nova entrada/ }))
    fireEvent.click(screen.getByRole('button', { name: /^Metas$/ }))
    fireEvent.click(
      screen.getByRole('button', {
        name: /Ver lançamentos e detalhes do mês/,
      }),
    )
    expect(onNewTransaction.mock.calls).toEqual([['expense'], ['income']])
    expect(onManagePlanning).toHaveBeenCalledTimes(1)
    expect(onSeeTransactions).toHaveBeenCalledWith()
  })

  it('busca por valor encontra o lançamento e categoria filtra', () => {
    const onSeeTransactions = vi.fn()
    renderDashboard(dataWithGoals(), { onSeeTransactions })
    fireEvent.change(
      screen.getByLabelText('Buscar lançamento pelo nome ou valor'),
      { target: { value: '687,00' } },
    )
    expect(screen.getAllByText('Mercado exemplo').length).toBeGreaterThan(0)
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Ver lançamentos de Alimentação neste mês',
      }),
    )
    expect(onSeeTransactions).toHaveBeenCalledWith({
      categoryId: 'cat-alimentacao',
    })
  })
})

describe('relatórios com recortes', () => {
  function renderReports() {
    return render(
      <ReportsScreen
        profile={profile}
        data={dataWithGoals()}
        month={financialMonthOf(todayISO(), 1)}
        onShiftMonth={() => {}}
        onEditTransaction={() => {}}
      />,
    )
  }

  it('padrão Todos e recorte cartão filtra totais e fica lembrado', () => {
    const first = renderReports()
    expect(screen.getByText('Recorte: Todos')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Recorte do relatório' }))
    fireEvent.click(screen.getByRole('button', { name: /Gastos com cartão/ }))
    expect(screen.getByText('Recorte: Gastos com cartão')).toBeTruthy()
    // Só a despesa do cartão: resultado negativo dela, sem o salário.
    expect(screen.getAllByText(/-R\$\s*687,00/).length).toBeGreaterThan(0)
    expect(
      window.localStorage.getItem('grana-clara:relatorio-recorte:perfil-1'),
    ).toBe('card')
    first.unmount()

    renderReports()
    expect(screen.getByText('Recorte: Gastos com cartão')).toBeTruthy()
    fireEvent.click(
      screen.getByRole('button', { name: 'Voltar ao padrão (Todos)' }),
    )
    expect(screen.getByText('Recorte: Todos')).toBeTruthy()
  })

  it('recorte por categoria e recorte vazio honesto', () => {
    renderReports()
    fireEvent.click(screen.getByRole('button', { name: 'Recorte do relatório' }))
    fireEvent.click(screen.getByRole('button', { name: /Alimentação/ }))
    expect(screen.getByText('Recorte: Categoria: Alimentação')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Recorte do relatório' }))
    fireEvent.click(screen.getByRole('button', { name: /Pendentes/ }))
    expect(screen.getByText('Nada neste recorte e período')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Ver todos' }))
    expect(screen.getByText('Recorte: Todos')).toBeTruthy()
  })
})

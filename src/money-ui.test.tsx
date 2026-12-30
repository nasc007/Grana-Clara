import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { useState } from 'react'
import {
  MoneyInput,
  MoneyTotals,
  maskMoneyValue,
  pastedMoneyValue,
} from './money-ui'
import {
  AccountFormSheet,
  TransactionFormSheet,
  type FinanceData,
} from './finance-ui'
import { GoalsSection } from './planning-ui'
import { db } from './infrastructure/db'
import { createProfile, listCategories } from './application/profiles'
import {
  createAccount,
  listAccounts,
  listTransactions,
} from './application/finance'
import { listGoals } from './application/planning'
import { totalBalanceCents } from './domain/finance'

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

describe('totais sem sobreposição', () => {
  it('entradas/saídas em duas colunas e resultado em linha própria', () => {
    const { container } = render(
      <MoneyTotals
        incomeCents={1_210_325}
        expenseCents={1_148_160}
        resultCents={62_165}
      />,
    )
    // Valores do print real (fictícios aqui): 5 dígitos com centavos.
    expect(screen.getByText(/12\.103,25/)).toBeTruthy()
    expect(screen.getByText(/11\.481,60/)).toBeTruthy()
    expect(screen.getByText(/621,65/)).toBeTruthy()
    const grid = container.firstElementChild
    expect(grid?.className).toContain('grid-cols-2')
    expect(grid?.className).not.toContain('grid-cols-3')
    const resultado = screen.getByText('Resultado do mês').parentElement
    expect(resultado?.className).toContain('col-span-2')
  })

  it('resultado negativo mostra o sinal', () => {
    render(
      <MoneyTotals incomeCents={10_000} expenseCents={25_000} resultCents={-15_000} />,
    )
    expect(screen.getByText(/-R\$\s*150,00/)).toBeTruthy()
  })
})

describe('saldo inicial negativo', () => {
  it('botão ± alterna o sinal e a conta salva negativa', async () => {
    const profile = await createProfile({ name: 'Pessoa Exemplo' })
    render(
      <AccountFormSheet
        profile={profile}
        onClose={() => {}}
        onSaved={async () => {}}
      />,
    )
    fireEvent.change(screen.getByPlaceholderText(/Banco Exemplo/), {
      target: { value: 'Conta no cheque especial' },
    })
    const saldo = screen.getByLabelText(/Saldo inicial em reais/)
    fireEvent.change(saldo, { target: { value: '1.234,56' } })

    const toggle = screen.getByRole('button', {
      name: /Alternar sinal do saldo inicial/,
    })
    fireEvent.click(toggle)
    expect((saldo as HTMLInputElement).value).toBe('-1.234,56')
    expect(toggle.getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(toggle)
    expect((saldo as HTMLInputElement).value).toBe('1.234,56')
    fireEvent.click(toggle)
    expect((saldo as HTMLInputElement).value).toBe('-1.234,56')

    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }))
    await waitFor(async () => {
      expect(await listAccounts(profile.id)).toHaveLength(1)
    })
    const [account] = await listAccounts(profile.id)
    expect(account.initialBalanceCents).toBe(-123_456)
    // Saldo total do perfil reflete o negativo.
    expect(totalBalanceCents([account], [])).toBe(-123_456)
  })
})

/** Digita dígito a dígito, como no teclado do celular. */
function typeDigits(input: HTMLInputElement, digits: string) {
  for (const digit of digits) {
    fireEvent.change(input, { target: { value: input.value + digit } })
  }
}

/** Apaga com backspace: some o último caractere exibido. */
function backspace(input: HTMLInputElement, times = 1) {
  for (let i = 0; i < times; i++) {
    fireEvent.change(input, { target: { value: input.value.slice(0, -1) } })
  }
}

function MoneyHarness({ allowNegative = false }: { allowNegative?: boolean }) {
  const [value, setValue] = useState('')
  return (
    <MoneyInput
      value={value}
      onChange={setValue}
      ariaLabel="Valor de teste em reais"
      allowNegative={allowNegative}
    />
  )
}

describe('máscara monetária ao digitar', () => {
  it('dígitos viram centavos com milhar e vírgula automáticos', () => {
    expect(maskMoneyValue('5')).toBe('0,05')
    expect(maskMoneyValue('50')).toBe('0,50')
    expect(maskMoneyValue('123456')).toBe('1.234,56')
    expect(maskMoneyValue('')).toBe('')
    expect(maskMoneyValue('abc')).toBe('')
    expect(maskMoneyValue('-123456', true)).toBe('-1.234,56')
    expect(maskMoneyValue('-123456')).toBe('1.234,56')
  })

  it('colar valor formatado ou com ponto/vírgula interpreta em reais', () => {
    expect(pastedMoneyValue('R$ 1.234,56')).toBe('1.234,56')
    expect(pastedMoneyValue('1234.56')).toBe('1.234,56')
    expect(pastedMoneyValue('50')).toBe('50,00')
    expect(pastedMoneyValue('12,5')).toBe('12,50')
    expect(pastedMoneyValue('-200,00', true)).toBe('-200,00')
    expect(pastedMoneyValue('-200,00')).toBe('200,00')
    expect(pastedMoneyValue('sem valor')).toBeNull()
  })

  it('digitar sequência formata, apagar anda para a direita e colar substitui', () => {
    render(<MoneyHarness />)
    const input = screen.getByLabelText(
      'Valor de teste em reais',
    ) as HTMLInputElement
    expect(input.getAttribute('inputmode')).toBe('decimal')

    typeDigits(input, '5')
    expect(input.value).toBe('0,05')
    typeDigits(input, '6')
    expect(input.value).toBe('0,56')
    typeDigits(input, '789')
    expect(input.value).toBe('567,89')
    typeDigits(input, '01')
    expect(input.value).toBe('56.789,01')

    backspace(input)
    expect(input.value).toBe('5.678,90')
    backspace(input, 4)
    expect(input.value).toBe('0,56')
    backspace(input)
    expect(input.value).toBe('0,05')
    backspace(input)
    expect(input.value).toBe('0,00')

    fireEvent.paste(input, {
      clipboardData: { getData: () => 'R$ 1.234,56' },
    })
    expect(input.value).toBe('1.234,56')
    fireEvent.paste(input, { clipboardData: { getData: () => '50' } })
    expect(input.value).toBe('50,00')

    // Selecionar tudo e apagar volta ao vazio (placeholder 0,00).
    fireEvent.change(input, { target: { value: '' } })
    expect(input.value).toBe('')
  })

  it('negativo só onde permitido, mantendo o sinal ao digitar', () => {
    render(<MoneyHarness allowNegative />)
    const input = screen.getByLabelText(
      'Valor de teste em reais',
    ) as HTMLInputElement
    fireEvent.paste(input, {
      clipboardData: { getData: () => '-200,00' },
    })
    expect(input.value).toBe('-200,00')
    typeDigits(input, '5')
    expect(input.value).toBe('-2.000,05')
  })

  it('lançamento salvo com valor mascarado grava os centavos certos', async () => {
    const profile = await createProfile({ name: 'Pessoa Exemplo' })
    const categories = await listCategories(profile.id)
    const account = await createAccount(profile.id, {
      name: 'Banco Exemplo',
      type: 'checking',
      color: '#8B5CF6',
      icon: 'landmark',
      initialBalanceCents: 100_000,
      initialBalanceDate: '2026-12-01',
    })
    const data: FinanceData = {
      accounts: [account],
      transactions: [],
      categories,
    }
    render(
      <TransactionFormSheet
        profile={profile}
        data={data}
        onClose={() => {}}
        onSaved={async () => {}}
      />,
    )
    const amount = screen.getByLabelText('Valor em reais') as HTMLInputElement
    typeDigits(amount, '4590')
    expect(amount.value).toBe('45,90')
    const categoryButtons = screen
      .getAllByRole('button')
      .filter((button) => button.getAttribute('aria-pressed') === 'false')
    fireEvent.click(categoryButtons[0])
    fireEvent.click(screen.getByRole('button', { name: 'Salvar lançamento' }))
    await waitFor(async () => {
      expect(await listTransactions(profile.id)).toHaveLength(1)
    })
    const [tx] = await listTransactions(profile.id)
    expect(tx.amountCents).toBe(4_590)
  })

  it('meta salva com valor alvo mascarado grava os centavos certos', async () => {
    const profile = await createProfile({ name: 'Pessoa Exemplo' })
    const data: FinanceData = { accounts: [], transactions: [], categories: [] }
    render(
      <GoalsSection profile={profile} data={data} onChanged={async () => {}} />,
    )
    fireEvent.click(screen.getByRole('button', { name: /Nova/ }))
    fireEvent.change(screen.getByPlaceholderText(/reserva de emergência/), {
      target: { value: 'Viagem Exemplo' },
    })
    const target = screen.getByLabelText(
      'Valor alvo em reais',
    ) as HTMLInputElement
    typeDigits(target, '500000')
    expect(target.value).toBe('5.000,00')
    fireEvent.click(screen.getByRole('button', { name: 'Criar meta' }))
    await waitFor(async () => {
      expect(await listGoals(profile.id)).toHaveLength(1)
    })
    const [goal] = await listGoals(profile.id)
    expect(goal.targetCents).toBe(500_000)
  })
})

describe('reconciliação nos detalhes do dashboard', () => {
  it('mostra começo do mês + resultado = fim do mês abaixo do cartão, com saldo de hoje no topo', async () => {
    const { Dashboard } = await import('./reports-ui')
    const { financialMonthOf } = await import('./domain/finance')
    const profile = {
      id: 'perfil-1',
      name: 'Pessoa Exemplo',
      avatarColor: '#A3E635',
      currency: 'BRL' as const,
      monthStartDay: 1,
      theme: 'auto' as const,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
    }
    const account = {
      id: 'conta-1',
      profileId: 'perfil-1',
      name: 'Conta exemplo',
      type: 'checking' as const,
      color: '#8B5CF6',
      icon: 'landmark',
      initialBalanceCents: -28_635,
      initialBalanceDate: '2026-11-01',
      archived: false,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
    }
    const baseTx = {
      profileId: 'perfil-1',
      accountId: 'conta-1',
      description: 'Exemplo fictício',
      tags: [],
      status: 'paid' as const,
      origin: 'manual' as const,
      createdAt: '2026-12-10T00:00:00.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z',
    }
    render(
      <Dashboard
        profile={profile}
        data={{
          accounts: [account],
          categories: [],
          transactions: [
            { ...baseTx, id: 't1', type: 'income' as const, amountCents: 179_510, date: '2026-12-05' },
            { ...baseTx, id: 't2', type: 'expense' as const, amountCents: 126_629, date: '2026-12-10' },
          ],
        }}
        month={financialMonthOf('2026-12-29', 1)}
        onShiftMonth={() => {}}
        onNewTransaction={() => {}}
        onManageAccounts={() => {}}
        onSeeTransactions={() => {}}
        onSeeReports={() => {}}
        onEditTransaction={() => {}}
      />,
    )
    expect(screen.getByText('Saldo total das contas hoje')).toBeTruthy()
    expect(screen.getByText('Saldo no começo do mês')).toBeTruthy()
    expect(screen.getByText(/-R\$\s*286,35/)).toBeTruthy()
    // Card simplificado: resultado aparece uma vez, nos detalhes abaixo, com sinal.
    expect(screen.getAllByText('Resultado do mês')).toHaveLength(1)
    expect(screen.getByText(/\+R\$\s*528,81/)).toBeTruthy()
    expect(screen.getByText('= Saldo no fim do mês')).toBeTruthy()
    expect(screen.getAllByText(/R\$\s*242,46/).length).toBeGreaterThanOrEqual(2)
    // Sem outros movimentos neste cenário, a linha não aparece.
    expect(screen.queryByText('Outros movimentos')).toBeNull()
  })
})

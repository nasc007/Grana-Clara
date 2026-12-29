import { beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MoneyTotals } from './money-ui'
import { AccountFormSheet } from './finance-ui'
import { db } from './infrastructure/db'
import { createProfile } from './application/profiles'
import { listAccounts } from './application/finance'
import { totalBalanceCents } from './domain/finance'

beforeEach(async () => {
  await db.transactions.clear()
  await db.accounts.clear()
  await db.categories.clear()
  await db.profiles.clear()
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
    const resultado = screen.getByText('Resultado').parentElement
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

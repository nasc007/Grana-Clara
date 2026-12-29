import { afterEach, beforeEach, describe, expect, it } from 'vitest'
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
import { ImportScreen } from './import-ui'

const CSV = `Conta;12345678
Titulares;
PESSOA EXEMPLO (***.000.000-**)
Saldo;1.250,00;Limite;2000

Data do Extrato;01/12/2026 00:00:00;Saldo;1.000,00
ID;Titulo;Valor;Tipo;Data;Documento;Protocolo;TipoComprovante;TipoTransacao;ComprovantePix;DataTransacao
0;SALDO ANTERIOR;1.000,00;Todos;01/12/2026 00:00:00;;;0;0;False;2026-12-01 00:00:00

Data do Extrato;02/12/2026 00:00:00;Saldo;1.250,00
ID;Titulo;Valor;Tipo;Data;Documento;Protocolo;TipoComprovante;TipoTransacao;ComprovantePix;DataTransacao
;CARTAO DEBITO - SUPERMERCADO EXEMPLO;150,00;Debito;02/12/2026 00:00:00;111222333;;1;0;False;2026-12-02 10:15:00
987654321;CREDITO PIX - Recebimento externo Pix;500,00;Credito;02/12/2026 00:00:00;;;2;34;True;2026-12-02 00:00:00
;DEBITO PIX - Pagamento Externo Pix;50,00;Debito;02/12/2026 00:00:00;;;2;34;True;2026-12-02 00:00:00
;DEBITO PIX - Pagamento Externo Pix;50,00;Debito;02/12/2026 00:00:00;;;2;34;True;2026-12-02 00:00:00
`

afterEach(() => cleanup())

beforeEach(async () => {
  await db.transactions.clear()
  await db.accounts.clear()
  await db.categories.clear()
  await db.profiles.clear()
  await db.imports.clear()
  await db.categoryRules.clear()
  window.localStorage.clear()
})

describe('tela de importação', () => {
  it('prévia, confirmação e reimportação sem duplicar', async () => {
    const profile = await createProfile({ name: 'Pessoa Exemplo' })
    const account = await createAccount(profile.id, {
      name: 'Ailos Exemplo',
      type: 'checking',
      color: '#A3E635',
      icon: 'landmark',
      initialBalanceCents: 100_000,
      initialBalanceDate: '2026-12-01',
    })
    const categories = await listCategories(profile.id)
    render(
      <ImportScreen
        profile={profile}
        data={{ accounts: [account], transactions: [], categories }}
        onChanged={async () => {}}
        onManageAccounts={() => {}}
      />,
    )
    const input = screen.getByLabelText(/Arquivo do extrato/)
    const file = new File([CSV], 'extrato-ficticio.csv', { type: 'text/csv' })
    fireEvent.change(input, { target: { files: [file] } })

    await waitFor(() =>
      expect(screen.getByText(/Prévia/)).toBeTruthy(),
    )
    expect(screen.getByText(/0 já estavam no app/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Importar 4/ }))

    await waitFor(() =>
      expect(screen.getByText(/Importação concluída/)).toBeTruthy(),
    )
    expect(screen.getByText(/Saldo conferido/)).toBeTruthy()
    expect(await listTransactions(profile.id)).toHaveLength(4)
    expect(screen.getByText(/A revisar — Ailos Exemplo \(3\)/)).toBeTruthy()

    // Reimporta o mesmo arquivo: prévia mostra tudo ignorado.
    fireEvent.change(input, { target: { files: [file] } })
    await waitFor(() =>
      expect(screen.getByText(/4 já estavam no app/)).toBeTruthy(),
    )
    fireEvent.click(screen.getByRole('button', { name: /Importar 0/ }))
    await waitFor(() =>
      expect(screen.getByText(/0 lançamento\(s\) novo\(s\)/)).toBeTruthy(),
    )
    expect(await listTransactions(profile.id)).toHaveLength(4)
  })

  it('fila a revisar mostra só a conta selecionada e troca com o seletor', async () => {
    const profile = await createProfile({ name: 'Pessoa Exemplo' })
    const ailos = await createAccount(profile.id, {
      name: 'Ailos Exemplo',
      type: 'checking',
      color: '#A3E635',
      icon: 'landmark',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-12-01',
    })
    const nubank = await createAccount(profile.id, {
      name: 'Nubank Exemplo',
      type: 'checking',
      color: '#8B5CF6',
      icon: 'landmark',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-12-01',
    })
    const now = new Date().toISOString()
    const reviewItem = (id: string, accountId: string, description: string) => ({
      id,
      profileId: profile.id,
      type: 'expense' as const,
      amountCents: 5_000,
      date: '2026-12-02',
      accountId,
      description,
      tags: [],
      status: 'paid' as const,
      origin: 'imported' as const,
      needsReview: true,
      createdAt: now,
      updatedAt: now,
    })
    await db.transactions.bulkAdd([
      reviewItem('rev-ailos-1', ailos.id, 'PIX AILOS EXEMPLO'),
      reviewItem('rev-ailos-2', ailos.id, 'PIX AILOS DOIS'),
      reviewItem('rev-nubank-1', nubank.id, 'PIX NUBANK EXEMPLO'),
    ])
    const categories = await listCategories(profile.id)
    render(
      <ImportScreen
        profile={profile}
        data={{ accounts: [ailos, nubank], transactions: [], categories }}
        onChanged={async () => {}}
        onManageAccounts={() => {}}
      />,
    )

    // Conta inicial selecionada: só os itens dela, com contador dela.
    await waitFor(() =>
      expect(screen.getByText(/A revisar — Ailos Exemplo \(2\)/)).toBeTruthy(),
    )
    expect(screen.getByText('PIX AILOS EXEMPLO')).toBeTruthy()
    expect(screen.queryByText('PIX NUBANK EXEMPLO')).toBeNull()

    // Trocar a conta no seletor troca a fila e o contador.
    fireEvent.change(
      screen.getByRole('combobox', { name: /Conta de destino/ }),
      {
      target: { value: nubank.id },
    })
    await waitFor(() =>
      expect(
        screen.getByText(/A revisar — Nubank Exemplo \(1\)/),
      ).toBeTruthy(),
    )
    expect(screen.getByText('PIX NUBANK EXEMPLO')).toBeTruthy()
    expect(screen.queryByText('PIX AILOS EXEMPLO')).toBeNull()
  })
})

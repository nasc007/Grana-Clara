import { beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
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
    expect(screen.getByText(/A revisar \(3\)/)).toBeTruthy()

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
})

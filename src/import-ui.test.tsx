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
    expect(screen.getByText(/A revisar — Ailos Exemplo \(Conta corrente\) \(3\)/)).toBeTruthy()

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
      expect(screen.getByText(/A revisar — Ailos Exemplo \(Conta corrente\) \(2\)/)).toBeTruthy(),
    )
    expect(screen.getByText('PIX AILOS EXEMPLO')).toBeTruthy()
    expect(screen.queryByText('PIX NUBANK EXEMPLO')).toBeNull()

    // Trocar a conta no seletor troca a fila e o contador.
    fireEvent.click(screen.getByRole('button', { name: 'Conta de destino' }))
    fireEvent.click(screen.getByRole('button', { name: /Nubank Exemplo \(Conta corrente\)/ }))
    await waitFor(() =>
      expect(
        screen.getByText(/A revisar — Nubank Exemplo \(Conta corrente\) \(1\)/),
      ).toBeTruthy(),
    )
    expect(screen.getByText('PIX NUBANK EXEMPLO')).toBeTruthy()
    expect(screen.queryByText('PIX AILOS EXEMPLO')).toBeNull()
  })

  it('descrição longa a revisar expande ao clicar e recolhe', async () => {
    const profile = await createProfile({ name: 'Pessoa Exemplo' })
    const account = await createAccount(profile.id, {
      name: 'Nubank Exemplo',
      type: 'checking',
      color: '#8B5CF6',
      icon: 'landmark',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-12-01',
    })
    const now = new Date().toISOString()
    const full =
      'Transferência enviada pelo Pix - PESSOA EXEMPLO DA SILVA - ' +
      '•••.123.456-•• - BANCO EXEMPLO S.A. (0001) Agência: 0001 Conta: 12345-6'
    await db.transactions.add({
      id: 'rev-longa',
      profileId: profile.id,
      type: 'expense',
      amountCents: 62_700,
      date: '2026-12-14',
      accountId: account.id,
      description: 'Transferência enviada pelo Pix',
      originalDescription: full,
      tags: [],
      status: 'paid',
      origin: 'imported',
      needsReview: true,
      createdAt: now,
      updatedAt: now,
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

    // Recolhida: descrição curta, detalhamento completo fora da tela.
    const toggle = (await screen.findAllByRole('button', {
      name: /Transferência enviada pelo Pix/,
    })).find((button) => button.hasAttribute('aria-expanded'))!
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText(full)).toBeNull()
    expect(screen.getByText('ver detalhes')).toBeTruthy()

    // Tocar expande: texto completo, sem truncar.
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    const expandedText = screen.getByText(full)
    expect(expandedText.className).not.toContain('truncate')
    expect(expandedText.className).toContain('break-words')
    expect(screen.getByText('recolher')).toBeTruthy()

    // Tocar de novo recolhe; controles do card seguem no lugar.
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText(full)).toBeNull()
    expect(
      screen.getByRole('button', { name: /Categoria de/ }),
    ).toBeTruthy()
    expect(
      screen.getByRole('button', { name: 'Aplicar categoria' }),
    ).toBeTruthy()
  })

  it('descrição longa na prévia de importação também expande', async () => {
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
    fireEvent.change(input, {
      target: {
        files: [new File([CSV], 'extrato-ficticio.csv', { type: 'text/csv' })],
      },
    })
    await waitFor(() => expect(screen.getByText(/Prévia/)).toBeTruthy())

    const toggle = screen.getByRole('button', {
      name: /CARTAO DEBITO - SUPERMERCADO EXEMPLO/,
    })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(
      screen.getByText('CARTAO DEBITO - SUPERMERCADO EXEMPLO').className,
    ).toContain('break-words')
  })

  it('conta e cartão com o mesmo nome aparecem diferenciados pelo tipo', async () => {
    const profile = await createProfile({ name: 'Pessoa Exemplo' })
    const checking = await createAccount(profile.id, {
      name: 'Ailos Exemplo',
      type: 'checking',
      color: '#A3E635',
      icon: 'landmark',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-12-01',
    })
    const card = await createAccount(profile.id, {
      name: 'Ailos Exemplo',
      type: 'credit_card',
      color: '#FB7185',
      icon: 'credit-card',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-12-01',
    })
    const categories = await listCategories(profile.id)
    render(
      <ImportScreen
        profile={profile}
        data={{ accounts: [checking, card], transactions: [], categories }}
        onChanged={async () => {}}
        onManageAccounts={() => {}}
      />,
    )
    // Seletor de destino distingue as homônimas pelo tipo.
    fireEvent.click(screen.getByRole('button', { name: 'Conta de destino' }))
    expect(
      screen.getByRole('button', { name: /Ailos Exemplo \(Conta corrente\)/ }),
    ).toBeTruthy()
    expect(
      screen.getByRole('button', { name: /Ailos Exemplo \(Cartão de crédito\)/ }),
    ).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    // Fila a revisar também diz de qual das duas é.
    await waitFor(() =>
      expect(
        screen.getByText(/A revisar — Ailos Exemplo \(Conta corrente\) \(0\)/),
      ).toBeTruthy(),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Conta de destino' }))
    fireEvent.click(
      screen.getByRole('button', { name: /Ailos Exemplo \(Cartão de crédito\)/ }),
    )
    await waitFor(() =>
      expect(
        screen.getByText(/A revisar — Ailos Exemplo \(Cartão de crédito\) \(0\)/),
      ).toBeTruthy(),
    )
  })
})

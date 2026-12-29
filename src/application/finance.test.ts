import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../infrastructure/db'
import { createProfile, listCategories } from './profiles'
import {
  createAccount,
  createCategory,
  createTransaction,
  deleteTransaction,
  listAccounts,
  listTransactions,
  setAccountArchived,
  updateAccount,
  updateCategory,
  updateTransaction,
} from './finance'
import { accountBalanceCents, totalBalanceCents } from '../domain/finance'

beforeEach(async () => {
  await db.transactions.clear()
  await db.accounts.clear()
  await db.categories.clear()
  await db.profiles.clear()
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
  return { profile, expense, income, account }
}

describe('contas', () => {
  it('cria, edita e arquiva conta; cartão guarda fechamento/vencimento/limite', async () => {
    const { profile, account } = await setup()
    const card = await createAccount(profile.id, {
      name: 'Cartão Exemplo',
      type: 'credit_card',
      color: '#FB7185',
      icon: 'credit-card',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-12-01',
      closingDay: 20,
      dueDay: 27,
      creditLimitCents: 300_000,
    })
    expect(card.closingDay).toBe(20)
    expect(card.creditLimitCents).toBe(300_000)

    const edited = await updateAccount(profile.id, account.id, {
      name: 'Banco Exemplo — corrente',
      type: 'checking',
      color: '#38BDF8',
      icon: 'landmark',
      initialBalanceCents: 120_000,
      initialBalanceDate: '2026-12-01',
    })
    expect(edited.name).toContain('corrente')
    expect(edited.initialBalanceCents).toBe(120_000)

    const archived = await setAccountArchived(profile.id, card.id, true)
    expect(archived.archived).toBe(true)
    expect(await listAccounts(profile.id)).toHaveLength(2)
  })

  it('permite mesmo nome em tipos diferentes e recusa mesmo nome+tipo', async () => {
    const { profile, account } = await setup()
    // "Banco Exemplo" corrente já existe; cartão com o mesmo nome pode.
    const card = await createAccount(profile.id, {
      name: 'Banco Exemplo',
      type: 'credit_card',
      color: '#FB7185',
      icon: 'credit-card',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-12-01',
    })
    expect(card.name).toBe(account.name)
    expect(card.type).toBe('credit_card')
    // Duplicado exato (mesmo nome e mesmo tipo) continua recusado.
    await expect(
      createAccount(profile.id, {
        name: 'banco exemplo',
        type: 'checking',
        color: '#A3E635',
        icon: 'landmark',
        initialBalanceCents: 0,
        initialBalanceDate: '2026-12-01',
      }),
    ).rejects.toThrow(/já existe uma conta desse tipo/i)
    await expect(
      createAccount(profile.id, {
        name: 'BANCO EXEMPLO',
        type: 'credit_card',
        color: '#A3E635',
        icon: 'credit-card',
        initialBalanceCents: 0,
        initialBalanceDate: '2026-12-01',
      }),
    ).rejects.toThrow(/já existe uma conta desse tipo/i)
  })

  it('renomeia cartão para o nome da conta corrente sem colidir', async () => {
    const { profile } = await setup()
    const card = await createAccount(profile.id, {
      name: 'Cartão Banco Exemplo',
      type: 'credit_card',
      color: '#FB7185',
      icon: 'credit-card',
      initialBalanceCents: -10_000,
      initialBalanceDate: '2026-12-01',
    })
    const renamed = await updateAccount(profile.id, card.id, {
      name: 'Banco Exemplo',
      type: 'credit_card',
      color: '#FB7185',
      icon: 'credit-card',
      initialBalanceCents: -10_000,
      initialBalanceDate: '2026-12-01',
    })
    expect(renamed.name).toBe('Banco Exemplo')
    // Renomear para nome+tipo de outra conta continua recusado.
    const savings = await createAccount(profile.id, {
      name: 'Reserva Exemplo',
      type: 'savings',
      color: '#A3E635',
      icon: 'piggy-bank',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-12-01',
    })
    await expect(
      updateAccount(profile.id, savings.id, {
        name: 'Banco Exemplo',
        type: 'checking',
        color: '#A3E635',
        icon: 'landmark',
        initialBalanceCents: 0,
        initialBalanceDate: '2026-12-01',
      }),
    ).rejects.toThrow(/já existe uma conta desse tipo/i)
  })

  it('mesmo nome+tipo em outro perfil não colide', async () => {
    await setup()
    const other = await createProfile({ name: 'Outra Pessoa' })
    const account = await createAccount(other.id, {
      name: 'Banco Exemplo',
      type: 'checking',
      color: '#8B5CF6',
      icon: 'landmark',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-12-01',
    })
    expect(account.profileId).toBe(other.id)
    expect(await listAccounts(other.id)).toHaveLength(1)
  })
})

describe('lançamentos', () => {
  it('lança receita e despesa e o saldo acompanha', async () => {
    const { profile, account, expense, income } = await setup()
    await createTransaction(profile.id, {
      type: 'income',
      amountCents: 250_000,
      date: '2026-12-05',
      accountId: account.id,
      categoryId: income.id,
      description: 'Salário fictício',
      tags: 'trabalho',
      status: 'paid',
    })
    await createTransaction(profile.id, {
      type: 'expense',
      amountCents: 32_150,
      date: '2026-12-06',
      accountId: account.id,
      categoryId: expense.id,
      description: 'Mercado fictício',
      tags: [],
      status: 'paid',
    })
    const transactions = await listTransactions(profile.id)
    expect(transactions).toHaveLength(2)
    expect(transactions[0].origin).toBe('manual')
    expect(accountBalanceCents(account, transactions)).toBe(317_850)
  })

  it('transferência entre contas não altera o total', async () => {
    const { profile, account } = await setup()
    const savings = await createAccount(profile.id, {
      name: 'Reserva Exemplo',
      type: 'savings',
      color: '#A3E635',
      icon: 'piggy-bank',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-12-01',
    })
    await createTransaction(profile.id, {
      type: 'transfer',
      amountCents: 40_000,
      date: '2026-12-07',
      accountId: account.id,
      destinationAccountId: savings.id,
      description: 'Guardar na reserva',
      tags: [],
      status: 'paid',
    })
    const accounts = await listAccounts(profile.id)
    const transactions = await listTransactions(profile.id)
    expect(totalBalanceCents(accounts, transactions)).toBe(100_000)
    expect(accountBalanceCents(savings, transactions)).toBe(40_000)
  })

  it('edita e exclui lançamento', async () => {
    const { profile, account, expense } = await setup()
    const created = await createTransaction(profile.id, {
      type: 'expense',
      amountCents: 10_000,
      date: '2026-12-08',
      accountId: account.id,
      categoryId: expense.id,
      description: 'Valor errado',
      tags: [],
      status: 'paid',
    })
    const edited = await updateTransaction(profile.id, created.id, {
      type: 'expense',
      amountCents: 8_500,
      date: '2026-12-08',
      accountId: account.id,
      categoryId: expense.id,
      description: 'Valor corrigido',
      tags: 'casa',
      status: 'pending',
    })
    expect(edited.amountCents).toBe(8_500)
    expect(edited.status).toBe('pending')
    expect(edited.tags).toEqual(['casa'])

    await deleteTransaction(profile.id, created.id)
    expect(await listTransactions(profile.id)).toHaveLength(0)
  })

  it('valida valor, categoria do tipo certo e destino da transferência', async () => {
    const { profile, account, expense } = await setup()
    const base = {
      date: '2026-12-09',
      accountId: account.id,
      description: 'Teste',
      tags: [],
      status: 'paid' as const,
    }
    await expect(
      createTransaction(profile.id, {
        ...base,
        type: 'expense',
        amountCents: 0,
        categoryId: expense.id,
      }),
    ).rejects.toThrow(/maior que zero/)
    await expect(
      createTransaction(profile.id, {
        ...base,
        type: 'income',
        amountCents: 1_000,
        categoryId: expense.id,
      }),
    ).rejects.toThrow(/categoria de receita/)
    await expect(
      createTransaction(profile.id, {
        ...base,
        type: 'transfer',
        amountCents: 1_000,
        destinationAccountId: account.id,
      }),
    ).rejects.toThrow(/diferente da origem/)
  })

  it('mantém contas e lançamentos separados por perfil', async () => {
    const a = await setup()
    const other = await createProfile({ name: 'Outra Pessoa' })
    await expect(
      createTransaction(other.id, {
        type: 'expense',
        amountCents: 1_000,
        date: '2026-12-10',
        accountId: a.account.id,
        categoryId: a.expense.id,
        description: 'Não pode vazar',
        tags: [],
        status: 'paid',
      }),
    ).rejects.toThrow(/conta deste perfil/)
    expect(await listAccounts(other.id)).toHaveLength(0)
    expect(await listTransactions(other.id)).toHaveLength(0)
    expect(await listTransactions(a.profile.id)).toHaveLength(0)
  })
})

describe('categorias', () => {
  it('cria e edita categoria do perfil', async () => {
    const { profile } = await setup()
    const created = await createCategory(profile.id, {
      name: 'Pets',
      kind: 'expense',
      color: '#F472B6',
    })
    const edited = await updateCategory(profile.id, created.id, {
      name: 'Pets e veterinário',
      kind: 'expense',
      color: '#FB7185',
    })
    expect(edited.name).toBe('Pets e veterinário')
    const categories = await listCategories(profile.id)
    expect(categories.some((c) => c.id === created.id)).toBe(true)
  })
})

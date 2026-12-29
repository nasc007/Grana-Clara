import {
  isValidISODate,
  normalizeTags,
  todayISO,
  type Account,
  type AccountType,
  type Transaction,
  type TransactionStatus,
  type TransactionType,
} from '../domain/finance'
import type { Category } from '../domain/profile'
import { db } from '../infrastructure/db'

function newId(): string {
  return crypto.randomUUID()
}

function nowISO(): string {
  return new Date().toISOString()
}

async function requireProfile(profileId: string): Promise<void> {
  const profile = await db.profiles.get(profileId)
  if (!profile) throw new Error('Perfil não encontrado.')
}

// ---------------------------------------------------------------- contas

export interface AccountInput {
  name: string
  type: AccountType
  institution?: string
  color: string
  icon: string
  initialBalanceCents: number
  initialBalanceDate: string
  closingDay?: number
  dueDay?: number
  creditLimitCents?: number
}

function validateAccountInput(input: AccountInput): AccountInput {
  const name = input.name.trim()
  if (!name) throw new Error('Informe um nome para a conta.')
  if (!Number.isInteger(input.initialBalanceCents)) {
    throw new Error('Saldo inicial inválido.')
  }
  if (!isValidISODate(input.initialBalanceDate)) {
    throw new Error('Informe a data do saldo inicial.')
  }
  const clean: AccountInput = {
    ...input,
    name,
    institution: input.institution?.trim() || undefined,
    closingDay: undefined,
    dueDay: undefined,
    creditLimitCents: undefined,
  }
  if (input.type === 'credit_card') {
    for (const [label, day] of [
      ['fechamento', input.closingDay],
      ['vencimento', input.dueDay],
    ] as const) {
      if (day !== undefined && (day < 1 || day > 31)) {
        throw new Error(`Dia de ${label} deve ser entre 1 e 31.`)
      }
    }
    if (
      input.creditLimitCents !== undefined &&
      input.creditLimitCents < 0
    ) {
      throw new Error('Limite do cartão não pode ser negativo.')
    }
    clean.closingDay = input.closingDay
    clean.dueDay = input.dueDay
    clean.creditLimitCents = input.creditLimitCents
  }
  return clean
}

export async function listAccounts(profileId: string): Promise<Account[]> {
  const accounts = await db.accounts
    .where('profileId')
    .equals(profileId)
    .toArray()
  return accounts.sort(
    (a, b) =>
      Number(a.archived) - Number(b.archived) ||
      a.createdAt.localeCompare(b.createdAt),
  )
}

export async function createAccount(
  profileId: string,
  input: AccountInput,
): Promise<Account> {
  await requireProfile(profileId)
  const clean = validateAccountInput(input)
  const existing = await listAccounts(profileId)
  if (
    existing.some(
      (account) =>
        !account.archived &&
        account.type === clean.type &&
        account.name.toLowerCase() === clean.name.toLowerCase(),
    )
  ) {
    throw new Error(
      'Já existe uma conta desse tipo com esse nome neste perfil. ' +
        'O mesmo nome pode ser usado em outro tipo (ex.: conta corrente e cartão do mesmo banco).',
    )
  }
  const now = nowISO()
  const account: Account = {
    id: newId(),
    profileId,
    ...clean,
    archived: false,
    createdAt: now,
    updatedAt: now,
  }
  await db.accounts.add(account)
  return account
}

export async function updateAccount(
  profileId: string,
  accountId: string,
  input: AccountInput,
): Promise<Account> {
  const current = await db.accounts.get(accountId)
  if (!current || current.profileId !== profileId) {
    throw new Error('Conta não encontrada neste perfil.')
  }
  const clean = validateAccountInput(input)
  const existing = await listAccounts(profileId)
  if (
    existing.some(
      (account) =>
        account.id !== accountId &&
        !account.archived &&
        account.type === clean.type &&
        account.name.toLowerCase() === clean.name.toLowerCase(),
    )
  ) {
    throw new Error(
      'Já existe uma conta desse tipo com esse nome neste perfil. ' +
        'O mesmo nome pode ser usado em outro tipo (ex.: conta corrente e cartão do mesmo banco).',
    )
  }
  const next: Account = {
    ...current,
    ...clean,
    closingDay: clean.closingDay,
    dueDay: clean.dueDay,
    creditLimitCents: clean.creditLimitCents,
    institution: clean.institution,
    updatedAt: nowISO(),
  }
  await db.accounts.put(next)
  return next
}

export async function setAccountArchived(
  profileId: string,
  accountId: string,
  archived: boolean,
): Promise<Account> {
  const current = await db.accounts.get(accountId)
  if (!current || current.profileId !== profileId) {
    throw new Error('Conta não encontrada neste perfil.')
  }
  const next = { ...current, archived, updatedAt: nowISO() }
  await db.accounts.put(next)
  return next
}

// ------------------------------------------------------------ categorias

export interface CategoryInput {
  name: string
  kind: Category['kind']
  color: string
}

export async function createCategory(
  profileId: string,
  input: CategoryInput,
): Promise<Category> {
  await requireProfile(profileId)
  const name = input.name.trim()
  if (!name) throw new Error('Informe um nome para a categoria.')
  const existing = await db.categories
    .where('profileId')
    .equals(profileId)
    .toArray()
  if (
    existing.some(
      (category) =>
        !category.archived &&
        category.kind === input.kind &&
        category.name.toLowerCase() === name.toLowerCase(),
    )
  ) {
    throw new Error('Já existe uma categoria com esse nome.')
  }
  const category: Category = {
    id: newId(),
    profileId,
    name,
    kind: input.kind,
    color: input.color,
    archived: false,
    createdAt: nowISO(),
  }
  await db.categories.add(category)
  return category
}

export async function updateCategory(
  profileId: string,
  categoryId: string,
  input: CategoryInput & { archived?: boolean },
): Promise<Category> {
  const current = await db.categories.get(categoryId)
  if (!current || current.profileId !== profileId) {
    throw new Error('Categoria não encontrada neste perfil.')
  }
  const name = input.name.trim()
  if (!name) throw new Error('Informe um nome para a categoria.')
  const next: Category = {
    ...current,
    name,
    kind: input.kind,
    color: input.color,
    archived: input.archived ?? current.archived,
  }
  await db.categories.put(next)
  return next
}

// ----------------------------------------------------------- lançamentos

export interface TransactionInput {
  type: TransactionType
  amountCents: number
  date: string
  accountId: string
  destinationAccountId?: string
  categoryId?: string
  description: string
  observation?: string
  /** Tags separadas por vírgula ou lista pronta. */
  tags: string[] | string
  status: TransactionStatus
}

export async function validateTransactionInput(
  profileId: string,
  input: TransactionInput,
): Promise<Omit<Transaction, 'id' | 'profileId' | 'origin' | 'createdAt' | 'updatedAt'>> {
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    throw new Error('Informe um valor maior que zero.')
  }
  if (!isValidISODate(input.date)) {
    throw new Error('Informe uma data válida.')
  }
  const account = await db.accounts.get(input.accountId)
  if (!account || account.profileId !== profileId) {
    throw new Error('Escolha uma conta deste perfil.')
  }

  let destinationAccountId: string | undefined
  let categoryId: string | undefined
  if (input.type === 'transfer') {
    if (!input.destinationAccountId) {
      throw new Error('Escolha a conta de destino da transferência.')
    }
    if (input.destinationAccountId === input.accountId) {
      throw new Error('A conta de destino precisa ser diferente da origem.')
    }
    const destination = await db.accounts.get(input.destinationAccountId)
    if (!destination || destination.profileId !== profileId) {
      throw new Error('Conta de destino não encontrada neste perfil.')
    }
    destinationAccountId = input.destinationAccountId
  } else {
    if (!input.categoryId) throw new Error('Escolha uma categoria.')
    const category = await db.categories.get(input.categoryId)
    if (!category || category.profileId !== profileId) {
      throw new Error('Categoria não encontrada neste perfil.')
    }
    const expectedKind = input.type === 'income' ? 'income' : 'expense'
    if (category.kind !== expectedKind) {
      throw new Error(
        input.type === 'income'
          ? 'Escolha uma categoria de receita.'
          : 'Escolha uma categoria de despesa.',
      )
    }
    categoryId = input.categoryId
  }

  const description = input.description.trim()
  return {
    type: input.type,
    amountCents: input.amountCents,
    date: input.date,
    accountId: input.accountId,
    destinationAccountId,
    categoryId,
    description:
      description ||
      (input.type === 'transfer'
        ? 'Transferência entre contas'
        : input.type === 'income'
          ? 'Receita'
          : 'Despesa'),
    observation: input.observation?.trim() || undefined,
    tags: Array.isArray(input.tags)
      ? normalizeTags(input.tags.join(','))
      : normalizeTags(input.tags),
    status: input.status,
  }
}

export async function listTransactions(
  profileId: string,
): Promise<Transaction[]> {
  const transactions = await db.transactions
    .where('profileId')
    .equals(profileId)
    .toArray()
  return transactions.sort(
    (a, b) =>
      b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
  )
}

export async function createTransaction(
  profileId: string,
  input: TransactionInput,
): Promise<Transaction> {
  await requireProfile(profileId)
  const clean = await validateTransactionInput(profileId, input)
  const now = nowISO()
  const transaction: Transaction = {
    id: newId(),
    profileId,
    ...clean,
    origin: 'manual',
    createdAt: now,
    updatedAt: now,
  }
  await db.transactions.add(transaction)
  return transaction
}

export async function updateTransaction(
  profileId: string,
  transactionId: string,
  input: TransactionInput,
): Promise<Transaction> {
  const current = await db.transactions.get(transactionId)
  if (!current || current.profileId !== profileId) {
    throw new Error('Lançamento não encontrado neste perfil.')
  }
  const clean = await validateTransactionInput(profileId, input)
  const next: Transaction = {
    ...current,
    ...clean,
    destinationAccountId: clean.destinationAccountId,
    categoryId: clean.categoryId,
    observation: clean.observation,
    updatedAt: nowISO(),
  }
  await db.transactions.put(next)
  return next
}

export async function deleteTransaction(
  profileId: string,
  transactionId: string,
): Promise<void> {
  const current = await db.transactions.get(transactionId)
  if (!current || current.profileId !== profileId) {
    throw new Error('Lançamento não encontrado neste perfil.')
  }
  await db.transactions.delete(transactionId)
}

/** Última conta usada no lançamento rápido, por perfil (só preferência). */
const LAST_ACCOUNT_PREFIX = 'grana-clara:last-account:'

export function getLastAccountId(profileId: string): string | null {
  try {
    return window.localStorage.getItem(LAST_ACCOUNT_PREFIX + profileId)
  } catch {
    return null
  }
}

export function setLastAccountId(profileId: string, accountId: string): void {
  try {
    window.localStorage.setItem(LAST_ACCOUNT_PREFIX + profileId, accountId)
  } catch {
    // Preferência vale só na sessão se não houver armazenamento.
  }
}

export { todayISO }

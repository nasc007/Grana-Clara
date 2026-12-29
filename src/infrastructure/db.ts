import Dexie, { type Table } from 'dexie'
import type { Category, Profile } from '../domain/profile'
import type { Account, Transaction } from '../domain/finance'
import type { CategoryRule, ImportRecord } from '../domain/import-record'
import type { Goal, GoalContribution, Recurrence } from '../domain/planning'

/**
 * Banco local (IndexedDB). Cada perfil tem seus dados separados por
 * `profileId` em todas as tabelas.
 *
 * v1 (Etapa 1): perfis e categorias.
 * v2 (Etapa 2): contas e lançamentos.
 * v3 (Etapa 4): histórico de importações e regras de categorização.
 * v4 (Etapa 5): recorrências, metas e aportes.
 */
export class GranaClaraDb extends Dexie {
  profiles!: Table<Profile, string>
  categories!: Table<Category, string>
  accounts!: Table<Account, string>
  transactions!: Table<Transaction, string>
  imports!: Table<ImportRecord, string>
  categoryRules!: Table<CategoryRule, string>
  recurrences!: Table<Recurrence, string>
  goals!: Table<Goal, string>
  goalContributions!: Table<GoalContribution, string>

  constructor(name = 'grana-clara') {
    super(name)
    this.version(1).stores({
      profiles: 'id, createdAt',
      categories: 'id, profileId, [profileId+kind]',
    })
    this.version(2).stores({
      profiles: 'id, createdAt',
      categories: 'id, profileId, [profileId+kind]',
      accounts: 'id, profileId, [profileId+archived]',
      transactions:
        'id, profileId, accountId, destinationAccountId, categoryId, date, [profileId+date], fingerprint',
    })
    this.version(3).stores({
      profiles: 'id, createdAt',
      categories: 'id, profileId, [profileId+kind]',
      accounts: 'id, profileId, [profileId+archived]',
      transactions:
        'id, profileId, accountId, destinationAccountId, categoryId, date, [profileId+date], fingerprint, importId',
      imports: 'id, profileId, accountId, importedAt',
      categoryRules: 'id, profileId, [profileId+kind]',
    })
    this.version(4).stores({
      profiles: 'id, createdAt',
      categories: 'id, profileId, [profileId+kind]',
      accounts: 'id, profileId, [profileId+archived]',
      transactions:
        'id, profileId, accountId, destinationAccountId, categoryId, date, [profileId+date], fingerprint, importId, seriesId, recurrenceId, occurrenceKey, goalId',
      imports: 'id, profileId, accountId, importedAt',
      categoryRules: 'id, profileId, [profileId+kind]',
      recurrences: 'id, profileId, [profileId+status]',
      goals: 'id, profileId, [profileId+status]',
      goalContributions: 'id, profileId, goalId',
    })
  }
}

export const db = new GranaClaraDb()

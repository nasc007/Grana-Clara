import Dexie, { type Table } from 'dexie'
import type { Category, Profile } from '../domain/profile'

/**
 * Banco local (IndexedDB). Cada perfil tem seus dados separados por
 * `profileId` em todas as tabelas. Tabelas de contas/lançamentos entram
 * nas próximas etapas, com migração versionada.
 */
export class GranaClaraDb extends Dexie {
  profiles!: Table<Profile, string>
  categories!: Table<Category, string>

  constructor(name = 'grana-clara') {
    super(name)
    this.version(1).stores({
      profiles: 'id, createdAt',
      categories: 'id, profileId, [profileId+kind]',
    })
  }
}

export const db = new GranaClaraDb()

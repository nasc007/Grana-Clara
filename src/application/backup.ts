import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  remapBackupIds,
  type BackupData,
  type BackupPreferences,
  type GranaBackup,
} from '../domain/backup'
import { db } from '../infrastructure/db'
import { getActiveProfileId, setActiveProfileId } from './profiles'

/**
 * Backup, restauração e apagar dados (Etapa 6).
 *
 * Tudo acontece no aparelho: o arquivo .grana é gerado e lido localmente,
 * nunca enviado para servidor. O backup não é criptografado na v1.
 */

const THEME_KEY = 'grana-clara:theme'
const LAST_ACCOUNT_PREFIX = 'grana-clara:last-account:'
const STORAGE_PREFIX = 'grana-clara:'

const TABLES = [
  db.profiles,
  db.categories,
  db.accounts,
  db.transactions,
  db.imports,
  db.categoryRules,
  db.recurrences,
  db.goals,
  db.goalContributions,
] as const

function readPreferences(profileIds: string[]): BackupPreferences {
  const preferences: BackupPreferences = {}
  try {
    const theme = window.localStorage.getItem(THEME_KEY)
    if (theme) preferences.theme = theme
    const active = getActiveProfileId()
    if (active && profileIds.includes(active)) {
      preferences.activeProfileId = active
    }
    const lastAccountByProfile: Record<string, string> = {}
    for (const profileId of profileIds) {
      const accountId = window.localStorage.getItem(
        LAST_ACCOUNT_PREFIX + profileId,
      )
      if (accountId) lastAccountByProfile[profileId] = accountId
    }
    if (Object.keys(lastAccountByProfile).length > 0) {
      preferences.lastAccountByProfile = lastAccountByProfile
    }
  } catch {
    // Sem armazenamento local, o backup vai sem preferências simples.
  }
  return preferences
}

/**
 * Gera o backup. `scope: 'all'` (padrão) leva todos os perfis do aparelho;
 * `scope: 'profile'` leva só o perfil informado.
 */
export async function createBackup(
  scope: 'all' | 'profile' = 'all',
  profileId?: string,
): Promise<GranaBackup> {
  const allProfiles = await db.profiles.orderBy('createdAt').toArray()
  const profiles =
    scope === 'profile'
      ? allProfiles.filter((profile) => profile.id === profileId)
      : allProfiles
  if (profiles.length === 0) {
    throw new Error('Nenhum perfil para incluir no backup.')
  }
  const ids = new Set(profiles.map((profile) => profile.id))
  const onlyIncluded = <T extends { profileId: string }>(rows: T[]): T[] =>
    rows.filter((row) => ids.has(row.profileId))

  const [categories, accounts, transactions, imports, categoryRules, recurrences, goals, goalContributions] =
    await Promise.all([
      db.categories.toArray(),
      db.accounts.toArray(),
      db.transactions.toArray(),
      db.imports.toArray(),
      db.categoryRules.toArray(),
      db.recurrences.toArray(),
      db.goals.toArray(),
      db.goalContributions.toArray(),
    ])

  const data: BackupData = {
    profiles,
    categories: onlyIncluded(categories),
    accounts: onlyIncluded(accounts),
    transactions: onlyIncluded(transactions),
    imports: onlyIncluded(imports),
    categoryRules: onlyIncluded(categoryRules),
    recurrences: onlyIncluded(recurrences),
    goals: onlyIncluded(goals),
    goalContributions: onlyIncluded(goalContributions),
  }

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    app: 'Grana Clara',
    exportedAt: new Date().toISOString(),
    scope,
    data,
    preferences: readPreferences(profiles.map((profile) => profile.id)),
  }
}

export function backupFileName(backup: GranaBackup): string {
  const date = (backup.exportedAt || new Date().toISOString()).slice(0, 10)
  return `grana-clara-backup-${date}.grana`
}

export type RestoreMode = 'replace' | 'new-profiles'

/**
 * Restaura um backup já validado.
 * - `replace`: apaga tudo que existe no aparelho e coloca o backup no
 *   lugar, com os mesmos IDs e impressões digitais.
 * - `new-profiles`: importa como perfis novos (IDs remapeados), sem tocar
 *   nos perfis existentes.
 * Retorna os IDs dos perfis restaurados.
 */
export async function restoreBackup(
  backup: GranaBackup,
  mode: RestoreMode,
): Promise<string[]> {
  const effective =
    mode === 'new-profiles'
      ? remapBackupIds(backup, () => crypto.randomUUID())
      : backup
  const { data } = effective

  await db.transaction('rw', TABLES, async () => {
    if (mode === 'replace') {
      for (const table of TABLES) await table.clear()
    }
    await db.profiles.bulkAdd(data.profiles)
    await db.categories.bulkAdd(data.categories)
    await db.accounts.bulkAdd(data.accounts)
    await db.transactions.bulkAdd(data.transactions)
    await db.imports.bulkAdd(data.imports)
    await db.categoryRules.bulkAdd(data.categoryRules)
    await db.recurrences.bulkAdd(data.recurrences)
    await db.goals.bulkAdd(data.goals)
    await db.goalContributions.bulkAdd(data.goalContributions)
  })

  if (mode === 'replace') {
    applyPreferences(effective)
  }
  return data.profiles.map((profile) => profile.id)
}

function applyPreferences(backup: GranaBackup): void {
  const profileIds = backup.data.profiles.map((profile) => profile.id)
  try {
    // Preferências antigas de perfis que não existem mais saem junto.
    clearLocalPreferences()
    const preferences = backup.preferences
    if (preferences?.theme) {
      window.localStorage.setItem(THEME_KEY, preferences.theme)
    }
    for (const [profileId, accountId] of Object.entries(
      preferences?.lastAccountByProfile ?? {},
    )) {
      if (profileIds.includes(profileId)) {
        window.localStorage.setItem(LAST_ACCOUNT_PREFIX + profileId, accountId)
      }
    }
  } catch {
    // Preferências simples são opcionais; os dados já foram restaurados.
  }
  const active =
    backup.preferences?.activeProfileId &&
    profileIds.includes(backup.preferences.activeProfileId)
      ? backup.preferences.activeProfileId
      : profileIds[0]
  setActiveProfileId(active ?? null)
}

function clearLocalPreferences(): void {
  try {
    const keys: string[] = []
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i)
      if (key?.startsWith(STORAGE_PREFIX)) keys.push(key)
    }
    for (const key of keys) window.localStorage.removeItem(key)
  } catch {
    // Sem armazenamento local, nada a limpar.
  }
}

/**
 * Apaga TODOS os dados do Grana Clara neste aparelho/navegador:
 * perfis, contas, lançamentos, regras, importações, recorrências, metas
 * e preferências simples. Não apaga arquivos de backup já baixados.
 */
export async function eraseAllData(): Promise<void> {
  await db.transaction('rw', TABLES, async () => {
    for (const table of TABLES) await table.clear()
  })
  clearLocalPreferences()
}

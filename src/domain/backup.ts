import type { Category, Profile } from './profile'
import type { Account, Transaction } from './finance'
import type { CategoryRule, ImportRecord } from './import-record'
import type { Goal, GoalContribution, Recurrence } from './planning'

/**
 * Backup completo do Grana Clara (arquivo `.grana`, JSON versionado).
 *
 * - O backup pode trazer **todos os perfis** do aparelho (padrão, o mais
 *   seguro para trocar de celular) ou **só o perfil atual**.
 * - Restaurar tem dois modos: **substituir tudo** (preserva IDs e
 *   impressões digitais exatamente como estavam — reimportar um extrato
 *   depois não duplica) ou **importar como perfis novos** (IDs
 *   remapeados, sem tocar nos perfis existentes; a impressão digital é
 *   ajustada para a nova conta, então a deduplicação continua valendo).
 * - O arquivo **não é criptografado** na v1: contém os dados financeiros
 *   em texto legível e deve ser guardado em lugar seguro.
 */

export const BACKUP_FORMAT = 'grana-clara-backup'
export const BACKUP_VERSION = 1

export interface BackupData {
  profiles: Profile[]
  categories: Category[]
  accounts: Account[]
  transactions: Transaction[]
  imports: ImportRecord[]
  categoryRules: CategoryRule[]
  recurrences: Recurrence[]
  goals: Goal[]
  goalContributions: GoalContribution[]
}

export interface BackupPreferences {
  /** Tema salvo no aparelho (a preferência por perfil vai no perfil). */
  theme?: string
  activeProfileId?: string
  /** Última conta usada por perfil (chave: profileId). */
  lastAccountByProfile?: Record<string, string>
}

export interface GranaBackup {
  format: typeof BACKUP_FORMAT
  version: number
  app: 'Grana Clara'
  exportedAt: string
  scope: 'all' | 'profile'
  data: BackupData
  preferences?: BackupPreferences
}

export interface BackupSummary {
  exportedAt: string
  scope: 'all' | 'profile'
  profileNames: string[]
  counts: Record<keyof BackupData, number>
}

const TABLES: Array<keyof BackupData> = [
  'profiles',
  'categories',
  'accounts',
  'transactions',
  'imports',
  'categoryRules',
  'recurrences',
  'goals',
  'goalContributions',
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Valida um objeto qualquer como backup do Grana Clara.
 * Erros são mensagens prontas para mostrar ao usuário.
 */
export function parseBackup(value: unknown): GranaBackup {
  if (!isRecord(value) || value.format !== BACKUP_FORMAT) {
    throw new Error(
      'Este arquivo não é um backup do Grana Clara (.grana). Confira se escolheu o arquivo certo.',
    )
  }
  if (typeof value.version !== 'number' || !Number.isInteger(value.version)) {
    throw new Error('Backup inválido: versão do arquivo não reconhecida.')
  }
  if (value.version > BACKUP_VERSION) {
    throw new Error(
      'Este backup foi feito por uma versão mais nova do Grana Clara. Atualize o aplicativo e tente de novo.',
    )
  }
  if (!isRecord(value.data)) {
    throw new Error('Backup inválido: faltam os dados no arquivo.')
  }
  const data = {} as BackupData
  for (const table of TABLES) {
    const rows = value.data[table]
    if (!Array.isArray(rows)) {
      throw new Error(`Backup inválido: a parte "${table}" está faltando ou corrompida.`)
    }
    for (const row of rows) {
      if (!isRecord(row) || typeof row.id !== 'string' || !row.id) {
        throw new Error(`Backup inválido: registro sem identificação em "${table}".`)
      }
    }
    // IDs repetidos dentro da mesma tabela indicam arquivo corrompido.
    const ids = new Set(rows.map((row) => (row as { id: string }).id))
    if (ids.size !== rows.length) {
      throw new Error(`Backup inválido: registros repetidos em "${table}".`)
    }
    data[table] = rows as never
  }
  if (data.profiles.length === 0) {
    throw new Error('Backup inválido: nenhum perfil no arquivo.')
  }
  // Tudo que tem profileId precisa pertencer a um perfil do arquivo,
  // para a restauração nunca criar dado órfão ou misturar perfis.
  const profileIds = new Set(data.profiles.map((profile) => profile.id))
  for (const table of TABLES) {
    if (table === 'profiles') continue
    for (const row of data[table] as Array<{ profileId?: unknown }>) {
      if (typeof row.profileId !== 'string' || !profileIds.has(row.profileId)) {
        throw new Error(
          'Backup inválido: há registros de um perfil que não está no arquivo.',
        )
      }
    }
  }
  return {
    format: BACKUP_FORMAT,
    version: value.version,
    app: 'Grana Clara',
    exportedAt:
      typeof value.exportedAt === 'string' ? value.exportedAt : '',
    scope: value.scope === 'profile' ? 'profile' : 'all',
    data,
    preferences: isRecord(value.preferences)
      ? (value.preferences as BackupPreferences)
      : undefined,
  }
}

/** Lê o texto de um arquivo .grana e valida. */
export function parseBackupText(text: string): GranaBackup {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error(
      'Não consegui ler este arquivo. Ele precisa ser um backup .grana gerado pelo Grana Clara.',
    )
  }
  return parseBackup(parsed)
}

export function summarizeBackup(backup: GranaBackup): BackupSummary {
  const counts = {} as Record<keyof BackupData, number>
  for (const table of TABLES) counts[table] = backup.data[table].length
  return {
    exportedAt: backup.exportedAt,
    scope: backup.scope,
    profileNames: backup.data.profiles.map((profile) => profile.name),
    counts,
  }
}

/**
 * Remapeia todos os IDs do backup para valores novos, para importar como
 * perfis novos sem colidir com o que já existe no aparelho.
 * Relações e a impressão digital de importação (que começa com o ID da
 * conta) são ajustadas junto — a deduplicação continua funcionando.
 */
export function remapBackupIds(
  backup: GranaBackup,
  newId: () => string,
): GranaBackup {
  const idMap = new Map<string, string>()
  const mapId = (oldId: string): string => {
    let mapped = idMap.get(oldId)
    if (!mapped) {
      mapped = newId()
      idMap.set(oldId, mapped)
    }
    return mapped
  }
  const mapOptional = (oldId: string | undefined): string | undefined =>
    oldId ? mapId(oldId) : oldId

  // Primeiro registra todos os IDs de entidades; séries de parcelas não
  // são entidades, mas o vínculo entre parcelas precisa se manter.
  for (const table of TABLES) {
    for (const row of backup.data[table]) mapId(row.id)
  }

  const data: BackupData = {
    profiles: backup.data.profiles.map((profile) => ({
      ...profile,
      id: mapId(profile.id),
    })),
    categories: backup.data.categories.map((category) => ({
      ...category,
      id: mapId(category.id),
      profileId: mapId(category.profileId),
    })),
    accounts: backup.data.accounts.map((account) => ({
      ...account,
      id: mapId(account.id),
      profileId: mapId(account.profileId),
    })),
    transactions: backup.data.transactions.map((tx) => ({
      ...tx,
      id: mapId(tx.id),
      profileId: mapId(tx.profileId),
      accountId: mapId(tx.accountId),
      destinationAccountId: mapOptional(tx.destinationAccountId),
      categoryId: mapOptional(tx.categoryId),
      importId: mapOptional(tx.importId),
      seriesId: mapOptional(tx.seriesId),
      recurrenceId: mapOptional(tx.recurrenceId),
      occurrenceKey: tx.occurrenceKey
        ? `${mapId(tx.occurrenceKey.split(':')[0])}:${tx.occurrenceKey
            .split(':')
            .slice(1)
            .join(':')}`
        : tx.occurrenceKey,
      goalId: mapOptional(tx.goalId),
      // A impressão digital começa com o ID da conta de destino.
      fingerprint: tx.fingerprint
        ? tx.fingerprint.startsWith(`${tx.accountId}|`)
          ? `${mapId(tx.accountId)}${tx.fingerprint.slice(tx.accountId.length)}`
          : tx.fingerprint
        : tx.fingerprint,
    })),
    imports: backup.data.imports.map((record) => ({
      ...record,
      id: mapId(record.id),
      profileId: mapId(record.profileId),
      accountId: mapId(record.accountId),
    })),
    categoryRules: backup.data.categoryRules.map((rule) => ({
      ...rule,
      id: mapId(rule.id),
      profileId: mapId(rule.profileId),
      categoryId: mapId(rule.categoryId),
    })),
    recurrences: backup.data.recurrences.map((recurrence) => ({
      ...recurrence,
      id: mapId(recurrence.id),
      profileId: mapId(recurrence.profileId),
      accountId: mapId(recurrence.accountId),
      categoryId: mapId(recurrence.categoryId),
    })),
    goals: backup.data.goals.map((goal) => ({
      ...goal,
      id: mapId(goal.id),
      profileId: mapId(goal.profileId),
      accountId: mapOptional(goal.accountId),
    })),
    goalContributions: backup.data.goalContributions.map((contribution) => ({
      ...contribution,
      id: mapId(contribution.id),
      profileId: mapId(contribution.profileId),
      goalId: mapId(contribution.goalId),
      sourceAccountId: mapOptional(contribution.sourceAccountId),
      transactionId: mapOptional(contribution.transactionId),
    })),
  }

  return { ...backup, data, preferences: undefined }
}

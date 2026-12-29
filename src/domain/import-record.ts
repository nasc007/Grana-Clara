import type { StatementFormat } from './import'

/** Registro de uma importação de extrato (histórico + desfazer). */
export interface ImportRecord {
  id: string
  profileId: string
  accountId: string
  fileName: string
  format: StatementFormat
  bankLabel: string
  periodStart?: string
  periodEnd?: string
  importedAt: string
  createdCount: number
  duplicateCount: number
  mergedCount: number
  /** Saldo final informado pelo banco no arquivo, em centavos. */
  statementFinalBalanceCents?: number
  /** ok = conferiu · divergent = diferença · unknown = sem saldo no arquivo. */
  balanceCheck: 'ok' | 'divergent' | 'unknown'
  /** Diferença (calculado − extrato) em centavos, quando divergente. */
  balanceDiffCents?: number
  undoneAt?: string
}

/** Regra aprendida: trecho da descrição do banco → categoria do perfil. */
export interface CategoryRule {
  id: string
  profileId: string
  /** Trecho normalizado (maiúsculas, sem acento). */
  pattern: string
  categoryId: string
  kind: 'income' | 'expense'
  createdAt: string
}

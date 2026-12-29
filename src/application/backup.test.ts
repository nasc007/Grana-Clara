import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../infrastructure/db'
import { parseBackupText, summarizeBackup } from '../domain/backup'
import { parseAilosCsv } from '../domain/import'
import { accountBalanceCents } from '../domain/finance'
import { createProfile, listCategories, listProfiles } from './profiles'
import {
  createAccount,
  createTransaction,
  listAccounts,
  listTransactions,
} from './finance'
import { buildPreview, confirmImport, listCategoryRules, listImports } from './imports'
import { addGoalContribution, createGoal, createRecurrence, listGoals } from './planning'
import { createBackup, eraseAllData, restoreBackup } from './backup'

/** Fixture fictícia no formato CSV da Ailos — nenhum dado real. */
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
`

beforeEach(async () => {
  await Promise.all([
    db.profiles.clear(),
    db.categories.clear(),
    db.accounts.clear(),
    db.transactions.clear(),
    db.imports.clear(),
    db.categoryRules.clear(),
    db.recurrences.clear(),
    db.goals.clear(),
    db.goalContributions.clear(),
  ])
  window.localStorage.clear()
})

async function setupRichProfile() {
  const profile = await createProfile({ name: 'Pessoa Exemplo', theme: 'dark' })
  const account = await createAccount(profile.id, {
    name: 'Banco Exemplo',
    type: 'checking',
    color: '#A3E635',
    icon: 'landmark',
    initialBalanceCents: 100_000,
    initialBalanceDate: '2026-12-01',
  })
  const savings = await createAccount(profile.id, {
    name: 'Reserva Exemplo',
    type: 'savings',
    color: '#8B5CF6',
    icon: 'piggy-bank',
    initialBalanceCents: 0,
    initialBalanceDate: '2026-12-01',
  })
  const statement = parseAilosCsv(CSV)
  await confirmImport(
    profile.id,
    'extrato.csv',
    await buildPreview(profile.id, account.id, statement),
  )
  const categories = await listCategories(profile.id)
  const moradia = categories.find((c) => c.name === 'Moradia')!
  await createRecurrence(profile.id, {
    type: 'expense',
    amountCents: 120_000,
    accountId: account.id,
    categoryId: moradia.id,
    description: 'Aluguel exemplo',
    tags: [],
    frequency: 'monthly',
    startDate: '2027-01-10',
  })
  const goal = await createGoal(profile.id, {
    name: 'Viagem exemplo',
    targetCents: 500_000,
    accountId: savings.id,
    color: '#A3E635',
  })
  await addGoalContribution(profile.id, goal.id, {
    amountCents: 20_000,
    date: '2026-12-03',
    sourceAccountId: account.id,
  })
  return { profile, account, savings, statement }
}

describe('backup e restauração (Etapa 6)', () => {
  it('backup → apagar tudo → restaurar preserva dados e deduplicação', async () => {
    const { profile, account, statement } = await setupRichProfile()
    const txBefore = await listTransactions(profile.id)
    const balanceBefore = accountBalanceCents(account, txBefore)

    const backup = await createBackup('all')
    const text = JSON.stringify(backup)
    const summary = summarizeBackup(parseBackupText(text))
    expect(summary.profileNames).toEqual(['Pessoa Exemplo'])
    expect(summary.counts.accounts).toBe(2)
    expect(summary.counts.imports).toBe(1)
    expect(summary.counts.recurrences).toBe(1)
    expect(summary.counts.goals).toBe(1)
    expect(summary.counts.goalContributions).toBe(1)

    await eraseAllData()
    expect(await listProfiles()).toHaveLength(0)
    expect(await db.transactions.count()).toBe(0)
    expect(window.localStorage.getItem('grana-clara:active-profile')).toBeNull()

    const restoredIds = await restoreBackup(parseBackupText(text), 'replace')
    expect(restoredIds).toEqual([profile.id])
    const profiles = await listProfiles()
    expect(profiles).toHaveLength(1)
    expect(profiles[0].theme).toBe('dark')
    const accounts = await listAccounts(profile.id)
    expect(accounts.map((a) => a.id)).toContain(account.id)
    const txAfter = await listTransactions(profile.id)
    expect(txAfter).toHaveLength(txBefore.length)
    expect(accountBalanceCents(account, txAfter)).toBe(balanceBefore)
    expect(await listImports(profile.id)).toHaveLength(1)
    expect(await listGoals(profile.id)).toHaveLength(1)

    // Reimportar o mesmo extrato depois de restaurar: nada duplica.
    const preview = await buildPreview(profile.id, account.id, statement)
    expect(preview.newCount).toBe(0)
    expect(preview.duplicateCount).toBe(3)
    const result = await confirmImport(profile.id, 'extrato.csv', preview)
    expect(result.createdCount).toBe(0)
    expect(await listTransactions(profile.id)).toHaveLength(txBefore.length)
  })

  it('backup de um perfil só não leva os outros', async () => {
    const { profile } = await setupRichProfile()
    const other = await createProfile({ name: 'Outra Pessoa' })
    const categories = await listCategories(other.id)
    const outros = categories.find((c) => c.name === 'Outros' && c.kind === 'expense')!
    const otherAccount = await createAccount(other.id, {
      name: 'Banco Outra',
      type: 'checking',
      color: '#38BDF8',
      icon: 'landmark',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-12-01',
    })
    await createTransaction(other.id, {
      type: 'expense',
      amountCents: 1_000,
      date: '2026-12-03',
      accountId: otherAccount.id,
      categoryId: outros.id,
      description: 'Gasto da outra pessoa',
      tags: [],
      status: 'paid',
    })

    const backup = await createBackup('profile', profile.id)
    expect(backup.data.profiles.map((p) => p.name)).toEqual(['Pessoa Exemplo'])
    expect(
      backup.data.transactions.every((tx) => tx.profileId === profile.id),
    ).toBe(true)
    expect(
      backup.data.accounts.every((a) => a.profileId === profile.id),
    ).toBe(true)

    const all = await createBackup('all')
    expect(all.data.profiles).toHaveLength(2)
  })

  it('importar como perfil novo não toca nos existentes e mantém deduplicação', async () => {
    const { profile, account, statement } = await setupRichProfile()
    const backup = await createBackup('all')
    const txCountBefore = await db.transactions.count()

    const [newProfileId] = await restoreBackup(backup, 'new-profiles')
    expect(newProfileId).not.toBe(profile.id)
    expect(await listProfiles()).toHaveLength(2)
    // Original intacto, cópia completa e separada.
    expect(await listTransactions(profile.id)).toHaveLength(
      txCountBefore,
    )
    const copiedTx = await listTransactions(newProfileId)
    expect(copiedTx).toHaveLength(txCountBefore)
    expect(copiedTx.every((tx) => tx.profileId === newProfileId)).toBe(true)
    const copiedAccounts = await listAccounts(newProfileId)
    const copiedAccount = copiedAccounts.find((a) => a.name === 'Banco Exemplo')!
    expect(copiedAccount.id).not.toBe(account.id)
    expect(await listCategoryRules(newProfileId)).toEqual(
      expect.arrayContaining(
        (await listCategoryRules(profile.id)).map((rule) =>
          expect.objectContaining({ pattern: rule.pattern }),
        ),
      ),
    )

    // A impressão digital foi ajustada para a nova conta: reimportar o
    // extrato na cópia também não duplica.
    const preview = await buildPreview(newProfileId, copiedAccount.id, statement)
    expect(preview.newCount).toBe(0)
    expect(preview.duplicateCount).toBe(3)
  })

  it('recusa arquivo inválido, de outro app e de versão futura', () => {
    expect(() => parseBackupText('não é json')).toThrow(/backup \.grana/)
    expect(() => parseBackupText('{"format":"outro-app"}')).toThrow(
      /não é um backup do Grana Clara/,
    )
    expect(() =>
      parseBackupText(
        JSON.stringify({
          format: 'grana-clara-backup',
          version: 99,
          data: {},
        }),
      ),
    ).toThrow(/versão mais nova/)
    expect(() =>
      parseBackupText(
        JSON.stringify({
          format: 'grana-clara-backup',
          version: 1,
          data: { profiles: [] },
        }),
      ),
    ).toThrow(/inválido/)
  })

  it('apagar tudo limpa tabelas e preferências locais', async () => {
    await setupRichProfile()
    window.localStorage.setItem('grana-clara:theme', 'dark')
    window.localStorage.setItem('grana-clara:welcome-dismissed', '1')
    window.localStorage.setItem('outro-app:chave', 'fica')
    await eraseAllData()
    expect(await db.profiles.count()).toBe(0)
    expect(await db.accounts.count()).toBe(0)
    expect(await db.goals.count()).toBe(0)
    expect(window.localStorage.getItem('grana-clara:theme')).toBeNull()
    expect(window.localStorage.getItem('grana-clara:welcome-dismissed')).toBeNull()
    expect(window.localStorage.getItem('outro-app:chave')).toBe('fica')
  })
})

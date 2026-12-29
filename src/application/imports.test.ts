import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../infrastructure/db'
import { createProfile, listCategories } from './profiles'
import {
  createAccount,
  createTransaction,
  listTransactions,
  updateTransaction,
} from './finance'
import { accountBalanceCents } from '../domain/finance'
import { parseAilosCsv, parseOfx } from '../domain/import'
import {
  buildPreview,
  categorizeReviewItem,
  confirmImport,
  listImports,
  listReviewQueue,
  undoImport,
} from './imports'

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

async function setup() {
  const profile = await createProfile({ name: 'Pessoa Exemplo' })
  const account = await createAccount(profile.id, {
    name: 'Ailos Exemplo',
    type: 'checking',
    color: '#A3E635',
    icon: 'landmark',
    initialBalanceCents: 100_000,
    initialBalanceDate: '2026-12-01',
  })
  return { profile, account }
}

describe('importação com deduplicação', () => {
  it('critério de aceite: importar o extrato duas vezes e nada duplicar, saldo conferindo', async () => {
    const { profile, account } = await setup()
    const statement = parseAilosCsv(CSV)

    const preview1 = await buildPreview(profile.id, account.id, statement)
    expect(preview1.newCount).toBe(4)
    expect(preview1.duplicateCount).toBe(0)
    const result1 = await confirmImport(profile.id, 'extrato.csv', preview1)
    expect(result1.createdCount).toBe(4)
    expect(result1.record.balanceCheck).toBe('ok')

    const afterFirst = await listTransactions(profile.id)
    expect(afterFirst).toHaveLength(4)
    expect(accountBalanceCents(account, afterFirst)).toBe(125_000)

    // Segunda importação do mesmo arquivo: tudo já existia.
    const preview2 = await buildPreview(profile.id, account.id, statement)
    expect(preview2.newCount).toBe(0)
    expect(preview2.duplicateCount).toBe(4)
    const result2 = await confirmImport(profile.id, 'extrato.csv', preview2)
    expect(result2.createdCount).toBe(0)
    expect(await listTransactions(profile.id)).toHaveLength(4)
    expect(accountBalanceCents(account, await listTransactions(profile.id))).toBe(
      125_000,
    )
  })

  it('edição do usuário em importado não é sobrescrita na reimportação', async () => {
    const { profile, account } = await setup()
    const statement = parseAilosCsv(CSV)
    await confirmImport(
      profile.id,
      'extrato.csv',
      await buildPreview(profile.id, account.id, statement),
    )
    const categories = await listCategories(profile.id)
    const lazer = categories.find((c) => c.name === 'Lazer e assinaturas')!
    const imported = (await listTransactions(profile.id)).find((tx) =>
      tx.description.includes('SUPERMERCADO'),
    )!
    await updateTransaction(profile.id, imported.id, {
      type: 'expense',
      amountCents: imported.amountCents,
      date: imported.date,
      accountId: account.id,
      categoryId: lazer.id,
      description: 'Compra do mês (editado)',
      tags: [],
      status: 'paid',
    })
    const preview = await buildPreview(profile.id, account.id, statement)
    expect(preview.duplicateCount).toBe(4)
    await confirmImport(profile.id, 'extrato.csv', preview)
    const after = (await listTransactions(profile.id)).find(
      (tx) => tx.id === imported.id,
    )!
    expect(after.description).toBe('Compra do mês (editado)')
    expect(after.categoryId).toBe(lazer.id)
    expect(after.originalDescription).toContain('SUPERMERCADO')
  })

  it('manual equivalente vira duvidoso e mesclar não duplica', async () => {
    const { profile, account } = await setup()
    const categories = await listCategories(profile.id)
    const mercado = categories.find((c) => c.name === 'Alimentação (mercado)')!
    await createTransaction(profile.id, {
      type: 'expense',
      amountCents: 15_000,
      date: '2026-12-02',
      accountId: account.id,
      categoryId: mercado.id,
      description: 'Mercado (manual)',
      tags: [],
      status: 'paid',
    })
    const statement = parseAilosCsv(CSV)
    const preview = await buildPreview(profile.id, account.id, statement)
    expect(preview.doubtfulCount).toBe(1)
    const result = await confirmImport(profile.id, 'extrato.csv', preview)
    expect(result.mergedCount).toBe(1)
    expect(result.createdCount).toBe(3)
    const all = await listTransactions(profile.id)
    expect(all).toHaveLength(4)
    const merged = all.find((tx) => tx.description === 'Mercado (manual)')!
    expect(merged.fingerprint).toBeTruthy()
    expect(accountBalanceCents(account, all)).toBe(125_000)
  })

  it('desfazer remove só o que a importação criou', async () => {
    const { profile, account } = await setup()
    const categories = await listCategories(profile.id)
    const outros = categories.find(
      (c) => c.name === 'Outros' && c.kind === 'expense',
    )!
    await createTransaction(profile.id, {
      type: 'expense',
      amountCents: 1_000,
      date: '2026-12-03',
      accountId: account.id,
      categoryId: outros.id,
      description: 'Manual que fica',
      tags: [],
      status: 'paid',
    })
    const statement = parseAilosCsv(CSV)
    const result = await confirmImport(
      profile.id,
      'extrato.csv',
      await buildPreview(profile.id, account.id, statement),
    )
    expect(await listTransactions(profile.id)).toHaveLength(5)
    const undo = await undoImport(profile.id, result.record.id)
    expect(undo.removed).toBe(4)
    const remaining = await listTransactions(profile.id)
    expect(remaining).toHaveLength(1)
    expect(remaining[0].description).toBe('Manual que fica')
    const history = await listImports(profile.id)
    expect(history[0].undoneAt).toBeTruthy()
    await expect(undoImport(profile.id, result.record.id)).rejects.toThrow(
      /já foi desfeita/,
    )
  })

  it('Pix genérico cai a revisar; categorizar com regra aplica aos iguais', async () => {
    const { profile, account } = await setup()
    const statement = parseAilosCsv(CSV)
    const result = await confirmImport(
      profile.id,
      'extrato.csv',
      await buildPreview(profile.id, account.id, statement),
    )
    // 1 Pix recebido + 2 Pix pagos genéricos = 3 a revisar.
    expect(result.reviewCount).toBe(3)
    const queue = await listReviewQueue(profile.id)
    expect(queue).toHaveLength(3)
    const categories = await listCategories(profile.id)
    const outros = categories.find(
      (c) => c.name === 'Outros' && c.kind === 'expense',
    )!
    const paidPix = queue.find((tx) => tx.type === 'expense')!
    const applied = await categorizeReviewItem(
      profile.id,
      paidPix.id,
      outros.id,
      true,
    )
    expect(applied.appliedTo).toBe(2)
    expect(await listReviewQueue(profile.id)).toHaveLength(1)
  })

  it('fila a revisar filtra pela conta e o lote não vaza para outra conta', async () => {
    const { profile, account } = await setup()
    const otherAccount = await createAccount(profile.id, {
      name: 'Nubank Exemplo',
      type: 'checking',
      color: '#8B5CF6',
      icon: 'landmark',
      initialBalanceCents: 100_000,
      initialBalanceDate: '2026-12-01',
    })
    const statement = parseAilosCsv(CSV)
    await confirmImport(
      profile.id,
      'extrato.csv',
      await buildPreview(profile.id, account.id, statement),
    )
    await confirmImport(
      profile.id,
      'extrato.csv',
      await buildPreview(profile.id, otherAccount.id, statement),
    )

    // Cada conta tem a sua fila; sem filtro, a fila do perfil soma as duas.
    expect(await listReviewQueue(profile.id)).toHaveLength(6)
    expect(await listReviewQueue(profile.id, account.id)).toHaveLength(3)
    const otherQueue = await listReviewQueue(profile.id, otherAccount.id)
    expect(otherQueue).toHaveLength(3)
    expect(otherQueue.every((tx) => tx.accountId === otherAccount.id)).toBe(
      true,
    )

    // Categorizar com regra aplica aos iguais só dentro da mesma conta.
    const categories = await listCategories(profile.id)
    const outros = categories.find(
      (c) => c.name === 'Outros' && c.kind === 'expense',
    )!
    const paidPix = (await listReviewQueue(profile.id, account.id)).find(
      (tx) => tx.type === 'expense',
    )!
    const applied = await categorizeReviewItem(
      profile.id,
      paidPix.id,
      outros.id,
      true,
    )
    expect(applied.appliedTo).toBe(2)
    expect(await listReviewQueue(profile.id, account.id)).toHaveLength(1)
    expect(await listReviewQueue(profile.id, otherAccount.id)).toHaveLength(3)

    // Outro perfil não enxerga a fila, nem filtrando pela conta alheia.
    const other = await createProfile({ name: 'Outra Pessoa' })
    expect(await listReviewQueue(other.id)).toHaveLength(0)
    expect(await listReviewQueue(other.id, account.id)).toHaveLength(0)
  })

  it('separação por perfil: importar num perfil não afeta o outro', async () => {
    const { profile, account } = await setup()
    const other = await createProfile({ name: 'Outra Pessoa' })
    const statement = parseAilosCsv(CSV)
    await confirmImport(
      profile.id,
      'extrato.csv',
      await buildPreview(profile.id, account.id, statement),
    )
    expect(await listTransactions(other.id)).toHaveLength(0)
    expect(await listImports(other.id)).toHaveLength(0)
    await expect(
      buildPreview(other.id, account.id, statement),
    ).rejects.toThrow(/conta deste perfil/)
  })
})

/** Fixture fictícia OFX (estrutura do Nubank) — nenhum dado real. */
const OFX = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
ENCODING:UTF-8
CHARSET:NONE

<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>BRL<BANKTRANLIST><DTSTART>20261201<DTEND>20261228
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261202103000[-3:BRT]<TRNAMT>500.00<FITID>fit-app-1<MEMO>Transferência recebida pelo Pix - PESSOA EXEMPLO - 000.000.000-00 - BANCO EXEMPLO</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261203141500[-3:BRT]<TRNAMT>-150.25<FITID>fit-app-2<MEMO>Compra no débito - SUPERMERCADO EXEMPLO</STMTTRN>
</BANKTRANLIST><LEDGERBAL><BALAMT>1349.75<DTASOF>20261228</LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`

describe('importação OFX (Nubank)', () => {
  it('importa, confere saldo, reimporta sem duplicar e período maior só traz novos', async () => {
    const { profile, account } = await setup()
    const statement = parseOfx(OFX)
    const preview1 = await buildPreview(profile.id, account.id, statement)
    expect(preview1.newCount).toBe(2)
    const result1 = await confirmImport(profile.id, 'extrato.ofx', preview1)
    expect(result1.createdCount).toBe(2)
    expect(result1.record.format).toBe('ofx')
    // Saldo inicial 1.000,00 + 500,00 - 150,25 = 1.349,75 do LEDGERBAL.
    expect(result1.record.balanceCheck).toBe('ok')

    const preview2 = await buildPreview(profile.id, account.id, statement)
    expect(preview2.newCount).toBe(0)
    expect(preview2.duplicateCount).toBe(2)
    const result2 = await confirmImport(profile.id, 'extrato.ofx', preview2)
    expect(result2.createdCount).toBe(0)
    expect(await listTransactions(profile.id)).toHaveLength(2)

    const bigger = parseOfx(
      OFX.replace(
        '</BANKTRANLIST>',
        '<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261229100000[-3:BRT]<TRNAMT>-10.00<FITID>fit-app-3<MEMO>Compra no débito - PADARIA EXEMPLO</STMTTRN></BANKTRANLIST>',
      ),
    )
    const preview3 = await buildPreview(profile.id, account.id, bigger)
    expect(preview3.duplicateCount).toBe(2)
    expect(preview3.newCount).toBe(1)
  })

  it('separação por perfil: outro perfil não enxerga nem reaproveita a importação', async () => {
    const { profile, account } = await setup()
    const statement = parseOfx(OFX)
    await confirmImport(
      profile.id,
      'extrato.ofx',
      await buildPreview(profile.id, account.id, statement),
    )
    const other = await createProfile({ name: 'Outra Pessoa' })
    await expect(buildPreview(other.id, account.id, statement)).rejects.toThrow(
      /conta deste perfil/,
    )
    const otherAccount = await createAccount(other.id, {
      name: 'Nubank Exemplo',
      type: 'checking',
      color: '#8B5CF6',
      icon: 'landmark',
      initialBalanceCents: 100_000,
      initialBalanceDate: '2026-12-01',
    })
    const preview = await buildPreview(other.id, otherAccount.id, statement)
    expect(preview.newCount).toBe(2)
    expect(await listTransactions(other.id)).toHaveLength(0)
  })
})

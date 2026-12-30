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
import {
  parseAilosCardPdfCells,
  parseAilosCsv,
  parseOfx,
  type PdfCell,
} from '../domain/import'
import {
  buildPreview,
  categorizeReviewItem,
  cleanDuplicates,
  confirmImport,
  flipPreviewSigns,
  listImports,
  listReviewQueue,
  previewDuplicateCleanup,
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

  it('trava de sinais: prévia invertida não confirma; invertendo, confirma certo', async () => {
    const { profile, account } = await setup()
    const statement = parseOfx(OFX)
    // Simula arquivo com sinais trocados: saldos provam a inversão.
    const inverted = {
      ...statement,
      initialBalanceCents: 100_000,
      lines: statement.lines.map((line) => ({
        ...line,
        type: line.type === 'income' ? ('expense' as const) : ('income' as const),
      })),
    }
    const preview = await buildPreview(profile.id, account.id, inverted)
    expect(preview.signsInverted).toBe(true)
    await expect(confirmImport(profile.id, 'extrato.ofx', preview)).rejects.toThrow(
      /sinais.*trocados/,
    )
    expect(await listTransactions(profile.id)).toHaveLength(0)

    const flipped = await flipPreviewSigns(profile.id, preview)
    expect(flipped.signsInverted).toBe(false)
    const result = await confirmImport(profile.id, 'extrato.ofx', flipped)
    expect(result.createdCount).toBe(2)
    expect(result.record.balanceCheck).toBe('ok')
    const txs = await listTransactions(profile.id)
    expect(txs.filter((tx) => tx.type === 'expense')).toHaveLength(1)
    expect(txs.filter((tx) => tx.type === 'income')).toHaveLength(1)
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

const CARD_OFX = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
ENCODING:UTF-8

<OFX><CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS><CURDEF>BRL<CCACCTFROM><ACCTID>0000</CCACCTFROM><BANKTRANLIST><DTSTART>20261201<DTEND>20261228
<CCSTMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261205<TRNAMT>200.00<FITID>card-app-1<MEMO>SUPERMERCADO EXEMPLO</CCSTMTTRN>
<CCSTMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261206<TRNAMT>50.00<FITID>card-app-2<MEMO>FARMACIA EXEMPLO</CCSTMTTRN>
<CCSTMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261207<TRNAMT>-30.00<FITID>card-app-3<MEMO>Estorno - SUPERMERCADO EXEMPLO</CCSTMTTRN>
</BANKTRANLIST><LEDGERBAL><BALAMT>220.00<DTASOF>20261228</LEDGERBAL></CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1></OFX>`

describe('importação de fatura de cartão (OFX)', () => {
  async function setupCard() {
    const profile = await createProfile({ name: 'Pessoa Exemplo' })
    const card = await createAccount(profile.id, {
      name: 'Cartão Exemplo',
      type: 'credit_card',
      color: '#8B5CF6',
      icon: 'credit-card',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-12-01',
      closingDay: 28,
      dueDay: 5,
      creditLimitCents: 100_000,
    })
    const checking = await createAccount(profile.id, {
      name: 'Conta Exemplo',
      type: 'checking',
      color: '#A3E635',
      icon: 'landmark',
      initialBalanceCents: 100_000,
      initialBalanceDate: '2026-12-01',
    })
    return { profile, card, checking }
  }

  it('compra aumenta a fatura/limite usado, estorno baixa, reimportar não duplica', async () => {
    const { profile, card } = await setupCard()
    const statement = parseOfx(CARD_OFX)
    const result = await confirmImport(
      profile.id,
      'fatura.ofx',
      await buildPreview(profile.id, card.id, statement),
    )
    expect(result.createdCount).toBe(3)
    expect(result.record.balanceCheck).toBe('ok') // fatura de R$ 220 confere
    const txs = await listTransactions(profile.id)
    const balance = accountBalanceCents(card, txs)
    expect(balance).toBe(-22_000) // fatura em aberto
    expect(Math.max(0, -balance)).toBe(22_000) // limite usado de R$ 1.000

    const again = await buildPreview(profile.id, card.id, statement)
    expect(again.newCount).toBe(0)
    expect(again.duplicateCount).toBe(3)
    await confirmImport(profile.id, 'fatura.ofx', again)
    expect(await listTransactions(profile.id)).toHaveLength(3)
  })

  it('recusa fatura de cartão em conta que não é cartão', async () => {
    const { profile, checking } = await setupCard()
    await expect(
      buildPreview(profile.id, checking.id, parseOfx(CARD_OFX)),
    ).rejects.toThrow(/conta do tipo "Cartão de crédito"/)
  })

  it('pagamento da fatura não conta como receita nem despesa (sem dupla contagem)', async () => {
    const { profile, card, checking } = await setupCard()
    await confirmImport(
      profile.id,
      'fatura.ofx',
      await buildPreview(profile.id, card.id, parseOfx(CARD_OFX)),
    )
    // Pagamento aparece no OFX do cartão (crédito) e no da conta (débito).
    const cardPayment = parseOfx(
      CARD_OFX.replace('</BANKTRANLIST>', '<CCSTMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261210<TRNAMT>-220.00<FITID>card-app-4<MEMO>Pagamento recebido</CCSTMTTRN></BANKTRANLIST>')
        .replace('<BALAMT>220.00', '<BALAMT>0.00'),
    )
    const payResult = await confirmImport(
      profile.id,
      'fatura2.ofx',
      await buildPreview(profile.id, card.id, cardPayment),
    )
    expect(payResult.createdCount).toBe(1)
    expect(payResult.record.balanceCheck).toBe('ok')

    const checkingOfx = parseOfx(
      `OFXHEADER:100\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>` +
        `<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261201<TRNAMT>1000.00<FITID>chk-app-1<MEMO>Salario Exemplo</STMTTRN>` +
        `<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261210<TRNAMT>-220.00<FITID>chk-app-2<MEMO>Pagamento de fatura</STMTTRN>` +
        `</BANKTRANLIST><LEDGERBAL><BALAMT>1780.00</LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`,
    )
    await confirmImport(
      profile.id,
      'conta.ofx',
      await buildPreview(profile.id, checking.id, checkingOfx),
    )

    const txs = await listTransactions(profile.id)
    const { periodTotals } = await import('../domain/finance')
    const totals = periodTotals(txs)
    // Entradas: salário 1000 + estorno 30. Saídas: compras 250.
    // O pagamento de 220 não entra em nenhum dos dois lados.
    expect(totals.incomeCents).toBe(103_000)
    expect(totals.expenseCents).toBe(25_000)
    expect(accountBalanceCents(card, txs)).toBe(0)
    expect(accountBalanceCents(checking, txs)).toBe(178_000)
    // Pagamento não fica na fila a revisar.
    expect(await listReviewQueue(profile.id, card.id)).toHaveLength(0)
  })

  it('pagamento já registrado como transferência manual mescla sem baixar duas vezes', async () => {
    const { profile, card, checking } = await setupCard()
    await createTransaction(profile.id, {
      type: 'transfer',
      amountCents: 22_000,
      date: '2026-12-10',
      accountId: checking.id,
      destinationAccountId: card.id,
      description: 'Pagamento da fatura (manual)',
      tags: [],
      status: 'paid',
    })
    const statement = parseOfx(
      CARD_OFX.replace('</BANKTRANLIST>', '<CCSTMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261210<TRNAMT>-220.00<FITID>card-app-4<MEMO>Pagamento recebido</CCSTMTTRN></BANKTRANLIST>')
        .replace('<BALAMT>220.00', '<BALAMT>0.00'),
    )
    const preview = await buildPreview(profile.id, card.id, statement)
    const payment = preview.lines.find((l) => l.line.cardPayment)!
    expect(payment.classification).toBe('doubtful')
    const result = await confirmImport(profile.id, 'fatura.ofx', preview)
    expect(result.mergedCount).toBe(1)
    const txs = await listTransactions(profile.id)
    // Transferência continua transferência; fatura zerada uma vez só.
    expect(txs.filter((tx) => tx.type === 'transfer')).toHaveLength(1)
    expect(accountBalanceCents(card, txs)).toBe(0)
    const again = await buildPreview(profile.id, card.id, statement)
    expect(again.duplicateCount).toBe(4)
  })

  it('separação por perfil na fatura do cartão', async () => {
    const { profile, card } = await setupCard()
    await confirmImport(
      profile.id,
      'fatura.ofx',
      await buildPreview(profile.id, card.id, parseOfx(CARD_OFX)),
    )
    const other = await createProfile({ name: 'Outra Pessoa' })
    const otherCard = await createAccount(other.id, {
      name: 'Cartão Exemplo',
      type: 'credit_card',
      color: '#8B5CF6',
      icon: 'credit-card',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-12-01',
    })
    const preview = await buildPreview(other.id, otherCard.id, parseOfx(CARD_OFX))
    expect(preview.newCount).toBe(3)
    expect(await listTransactions(other.id)).toHaveLength(0)
  })
})

describe('fatura aberta lançada à mão → fatura fechada importada', () => {
  it('compra manual no cartão mescla com a fatura fechada, zero duplicado', async () => {
    const profile = await createProfile({ name: 'Pessoa Exemplo' })
    const card = await createAccount(profile.id, {
      name: 'Cartão Exemplo',
      type: 'credit_card',
      color: '#8B5CF6',
      icon: 'credit-card',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-12-01',
      creditLimitCents: 100_000,
    })
    // Durante o mês (fatura aberta, sem arquivo): lança pelo botão +.
    // Data propositalmente distante da do arquivo (lançou depois, de memória).
    const mercado = (await listCategories(profile.id)).find(
      (c) => c.name === 'Alimentação (mercado)',
    )!
    await createTransaction(profile.id, {
      type: 'expense',
      amountCents: 20_000,
      date: '2026-12-20',
      accountId: card.id,
      categoryId: mercado.id,
      description: 'Supermercado Exemplo',
      tags: [],
      status: 'paid',
    })
    // Fatura fechou: importa o OFX que contém a mesma compra (05/12).
    const preview = await buildPreview(profile.id, card.id, parseOfx(CARD_OFX))
    const compra = preview.lines.find((l) => l.line.amountCents === 20_000)!
    expect(compra.classification).toBe('doubtful')
    expect(preview.newCount).toBe(2)
    const result = await confirmImport(profile.id, 'fatura.ofx', preview)
    expect(result.mergedCount).toBe(1)
    expect(result.createdCount).toBe(2)
    const txs = await listTransactions(profile.id)
    expect(txs).toHaveLength(3) // manual mesclada + farmácia + estorno
    expect(accountBalanceCents(card, txs)).toBe(-22_000)
    // Reimportar a mesma fatura fechada: tudo duplicado, nada entra.
    const again = await buildPreview(profile.id, card.id, parseOfx(CARD_OFX))
    expect(again.duplicateCount).toBe(3)
    expect(again.newCount).toBe(0)
  })
})

describe('importação da fatura do cartão Ailos (PDF)', () => {
  // Fixture fictícia mínima, mesma estrutura do PDF real — sem dados reais.
  const cells: PdfCell[] = [
    { page: 0, x: 39, y: 610, text: 'RESUMO DA FATURA' },
    { page: 0, x: 42, y: 594, text: 'DATA DE FECHAMENTO DA FATURA' },
    { page: 0, x: 227, y: 594, text: '11/12/2026' },
    { page: 0, x: 42, y: 575, text: 'FATURA ANTERIOR' },
    { page: 0, x: 238, y: 575, text: '500,00' },
    { page: 0, x: 42, y: 468, text: 'SALDO TOTAL' },
    { page: 0, x: 232, y: 468, text: '= 300,00' },
    { page: 1, x: 21, y: 754, text: 'LANÇAMENTOS - AILOS MASTERCARD EXEMPLO' },
    { page: 1, x: 26, y: 728, text: 'MOVIMENTAÇÕES DA CONTA' },
    { page: 1, x: 68, y: 693, text: 'PAGAMENTO-BOLETO' },
    { page: 1, x: 26, y: 689, text: '10 NOV' },
    { page: 1, x: 237, y: 689, text: '-R$ 500,00' },
    { page: 1, x: 68, y: 685, text: 'INTERNET' },
    { page: 1, x: 26, y: 614, text: 'DATA' },
    { page: 1, x: 68, y: 614, text: 'DESCRIÇÃO' },
    { page: 1, x: 68, y: 580, text: 'SUPERMERCADO EXEMPLO' },
    { page: 1, x: 26, y: 576, text: '05 DEZ' },
    { page: 1, x: 172, y: 576, text: 'BLUMENAU' },
    { page: 1, x: 242, y: 576, text: 'R$ 300,00' },
  ]

  it('exige conta cartão, importa sem dupla contagem e reimportar não duplica', async () => {
    const { profile, account } = await setup()
    const statement = parseAilosCardPdfCells(cells)
    await expect(
      buildPreview(profile.id, account.id, statement),
    ).rejects.toThrow(/fatura de um cartão/)

    const card = await createAccount(profile.id, {
      name: 'Cartão Ailos Exemplo',
      type: 'credit_card',
      color: '#8B5CF6',
      icon: 'credit-card',
      initialBalanceCents: -50_000, // fatura anterior em aberto
      initialBalanceDate: '2026-11-01',
      creditLimitCents: 500_000,
    })
    const preview = await buildPreview(profile.id, card.id, statement)
    expect(preview.newCount).toBe(2)
    const result = await confirmImport(profile.id, 'fatura.pdf', preview)
    expect(result.createdCount).toBe(2)
    expect(result.record.format).toBe('ailos-card-pdf')
    expect(result.record.balanceCheck).toBe('ok')
    const txs = await listTransactions(profile.id)
    expect(accountBalanceCents(card, txs)).toBe(-30_000)
    const pagamento = txs.find((tx) => tx.cardPayment)!
    expect(pagamento.type).toBe('income')
    expect(pagamento.categoryId).toBeUndefined()

    const again = await buildPreview(
      profile.id,
      card.id,
      parseAilosCardPdfCells(cells),
    )
    expect(again.duplicateCount).toBe(2)
    expect(again.newCount).toBe(0)

    // Outro perfil não enxerga nada desta importação.
    const other = await createProfile({ name: 'Outra Pessoa' })
    const otherCard = await createAccount(other.id, {
      name: 'Cartão Exemplo',
      type: 'credit_card',
      color: '#8B5CF6',
      icon: 'credit-card',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-12-01',
    })
    const otherPreview = await buildPreview(
      other.id,
      otherCard.id,
      parseAilosCardPdfCells(cells),
    )
    expect(otherPreview.newCount).toBe(2)
    expect(await listTransactions(other.id)).toHaveLength(0)
  })
})

describe('duplicidade entre formatos e limpeza', () => {
  const OFX_AILOS = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
<DTSTART>20261202<DTEND>20261202
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261202<TRNAMT>150,00<FITID>0<MEMO>CARTAO DEBITO - SUPERMERCADO EXEMPLO</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261202<TRNAMT>500,00<FITID>0<MEMO>CREDITO PIX - Recebimento externo Pix</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261202<TRNAMT>50,00<FITID>0<MEMO>DEBITO PIX - Pagamento Externo Pix</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261202<TRNAMT>50,00<FITID>0<MEMO>DEBITO PIX - Pagamento Externo Pix</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`

  it('CSV depois OFX do mesmo período não duplica (FITID vazio/0)', async () => {
    const { profile, account } = await setup()
    await confirmImport(
      profile.id,
      'extrato.csv',
      await buildPreview(profile.id, account.id, parseAilosCsv(CSV)),
    )
    const preview = await buildPreview(
      profile.id,
      account.id,
      parseOfx(OFX_AILOS),
    )
    expect(preview.newCount).toBe(0)
    expect(preview.duplicateCount).toBe(4)
    const result = await confirmImport(profile.id, 'extrato.ofx', preview)
    expect(result.createdCount).toBe(0)
    expect(await listTransactions(profile.id)).toHaveLength(4)
  })

  it('reimportar após importação invertida corrige o sinal sem duplicar', async () => {
    const { profile, account } = await setup()
    const statement = parseAilosCsv(CSV)
    const inverted = {
      ...statement,
      lines: statement.lines.map((line) => ({
        ...line,
        type: line.type === 'income' ? ('expense' as const) : ('income' as const),
      })),
      initialBalanceCents: undefined,
      finalBalanceCents: undefined,
    }
    await confirmImport(
      profile.id,
      'invertido.csv',
      await buildPreview(profile.id, account.id, inverted),
    )
    const preview = await buildPreview(profile.id, account.id, statement)
    expect(preview.newCount).toBe(0)
    expect(preview.doubtfulCount).toBe(4)
    expect(
      preview.lines.every((l) => l.doubtfulReason === 'sign-mismatch'),
    ).toBe(true)
    const result = await confirmImport(profile.id, 'extrato.csv', preview)
    expect(result.createdCount).toBe(0)
    expect(result.mergedCount).toBe(4)
    const txs = await listTransactions(profile.id)
    expect(txs).toHaveLength(4)
    expect(accountBalanceCents(account, txs)).toBe(125_000)
  })

  it('limpeza remove excedente mantendo categorizado e mostra efeito no saldo', async () => {
    const { profile, account } = await setup()
    await confirmImport(
      profile.id,
      'extrato.csv',
      await buildPreview(profile.id, account.id, parseAilosCsv(CSV)),
    )
    const txs = await listTransactions(profile.id)
    const market = txs.find((tx) => tx.description.includes('SUPERMERCADO'))!
    const categories = await listCategories(profile.id)
    const food = categories.find((c) => c.name === 'Alimentação (mercado)')!
    await db.transactions.put({ ...market, categoryId: food.id, needsReview: undefined })
    // Cópia criada por importação em outro formato (identidade diferente).
    await db.transactions.add({
      ...market,
      id: 'copia-ofx',
      categoryId: undefined,
      needsReview: true,
      fingerprint: 'identidade-ofx',
      documentId: undefined,
      importId: 'outra-importacao',
    })
    const preview = await previewDuplicateCleanup(profile.id, account.id)
    const group = preview.groups.find((g) => g.keeper.id === market.id)!
    expect(group).toBeDefined()
    expect(group.candidates.map((c) => c.transaction.id)).toEqual(['copia-ofx'])
    expect(group.candidates[0].manual).toBe(false)
    // Remover despesa duplicada devolve o valor ao saldo.
    expect(group.candidates[0].balanceEffectCents).toBe(15_000)
    // O lançamento que fica nunca pode ser removido pela limpeza.
    await expect(
      cleanDuplicates(profile.id, account.id, [market.id]),
    ).rejects.toThrow()
    const result = await cleanDuplicates(profile.id, account.id, ['copia-ofx'])
    expect(result.removed).toBe(1)
    expect(result.balanceAfterCents).toBe(result.balanceBeforeCents + 15_000)
    const after = await listTransactions(profile.id)
    expect(after.find((tx) => tx.id === market.id)?.categoryId).toBe(food.id)
    expect(after.some((tx) => tx.id === 'copia-ofx')).toBe(false)
  })

  it('manual equivalente aparece como candidato manual, nunca pré-marcado pela API', async () => {
    const { profile, account } = await setup()
    await confirmImport(
      profile.id,
      'extrato.csv',
      await buildPreview(profile.id, account.id, parseAilosCsv(CSV)),
    )
    const categories = await listCategories(profile.id)
    const manual = await createTransaction(profile.id, {
      type: 'expense',
      amountCents: 15_000,
      date: '2026-12-02',
      accountId: account.id,
      categoryId: categories.find((c) => c.kind === 'expense')!.id,
      description: 'CARTAO DEBITO - SUPERMERCADO EXEMPLO',
      tags: '',
      status: 'paid',
    })
    // Manual sem categoria/editado perde para o importado categorizado.
    await db.transactions.put({
      ...manual,
      categoryId: undefined,
      needsReview: true,
      updatedAt: manual.createdAt,
    })
    const preview = await previewDuplicateCleanup(profile.id, account.id)
    const candidate = preview.groups
      .flatMap((g) => g.candidates)
      .find((c) => c.transaction.id === manual.id)
    expect(candidate?.manual).toBe(true)
    // Sem confirmação explícita (ID não enviado), nada sai.
    const result = await cleanDuplicates(profile.id, account.id, [])
    expect(result.removed).toBe(0)
    expect(
      (await listTransactions(profile.id)).some((tx) => tx.id === manual.id),
    ).toBe(true)
  })
})

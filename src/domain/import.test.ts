import { describe, expect, it } from 'vitest'
import {
  classifyLines,
  findDuplicateGroups,
  isGenericPix,
  lineFingerprint,
  parseAilosCsv,
  parseAilosPdfText,
  parseOfx,
  rulePatternFromDescription,
  statementSignCheck,
  suggestCategoryId,
  type ParsedLine,
} from './import'
import type { Transaction } from './finance'

/** Fixture fictícia no formato CSV da Ailos — nenhum dado real. */
const CSV_FIXTURE = `Conta;12345678
Titulares;
PESSOA EXEMPLO (***.000.000-**)
Saldo;1.350,00;Limite;2000

Data do Extrato;01/12/2026 00:00:00;Saldo;1.000,00
ID;Titulo;Valor;Tipo;Data;Documento;Protocolo;TipoComprovante;TipoTransacao;ComprovantePix;DataTransacao
0;SALDO ANTERIOR;1.000,00;Todos;01/12/2026 00:00:00;;;0;0;False;2026-12-01 00:00:00

Data do Extrato;02/12/2026 00:00:00;Saldo;1.350,00
ID;Titulo;Valor;Tipo;Data;Documento;Protocolo;TipoComprovante;TipoTransacao;ComprovantePix;DataTransacao
;CARTAO DEBITO - SUPERMERCADO EXEMPLO;150,00;Debito;02/12/2026 00:00:00;111222333;;1;0;False;2026-11-30 10:15:00
987654321;CREDITO PIX - Recebimento externo Pix;500,00;Credito;02/12/2026 00:00:00;;;2;34;True;2026-12-02 00:00:00
;DEBITO PIX - Pagamento Externo Pix;50,00;Debito;02/12/2026 00:00:00;;;2;34;True;2026-12-02 00:00:00
;DEBITO PIX - Pagamento Externo Pix;50,00;Debito;02/12/2026 00:00:00;;;2;34;True;2026-12-02 00:00:00
`

const PDF_ROWS = [
  'Extrato conta corrente',
  'Saldo inicial do período: R$ 1.000,00 Total de entradas: R$ 500,00',
  'Saldo final do período: R$ 1.350,00 Total de saídas: R$ 150,00',
  '01/12/2026 SALDO ANTERIOR - 1.000,00',
  '02/12/2026 CARTAO DEBITO-SUPERMERCADO EXEMPLO 111222333 150,00 850,00',
  '02/12/2026 CREDITO PIX-Recebimento externo Pix 500,00 1.350,00',
]

describe('parse Ailos CSV', () => {
  it('lê cabeçalho, blocos por dia, sinal explícito e data real da transação', () => {
    const statement = parseAilosCsv(CSV_FIXTURE)
    expect(statement.format).toBe('ailos-csv')
    expect(statement.lines).toHaveLength(4)
    expect(statement.finalBalanceCents).toBe(135_000)
    expect(statement.initialBalanceCents).toBe(100_000)
    const card = statement.lines[0]
    expect(card.type).toBe('expense')
    expect(card.amountCents).toBe(15_000)
    expect(card.date).toBe('2026-11-30') // DataTransacao
    expect(card.statementDate).toBe('2026-12-02')
    expect(card.documentId).toBe('111222333')
    const pix = statement.lines[1]
    expect(pix.type).toBe('income')
    expect(pix.documentId).toBe('987654321')
  })

  it('recusa arquivo sem lançamentos reconhecíveis', () => {
    expect(() => parseAilosCsv('a;b;c\n1;2;3')).toThrow(/Não reconheci/)
  })
})

describe('parse Ailos PDF (texto extraído)', () => {
  it('deduz o sinal pela variação do saldo e lê saldo inicial/final', () => {
    const statement = parseAilosPdfText(PDF_ROWS)
    expect(statement.lines).toHaveLength(2)
    expect(statement.lines[0].type).toBe('expense')
    expect(statement.lines[0].documentId).toBe('111222333')
    expect(statement.lines[1].type).toBe('income')
    expect(statement.finalBalanceCents).toBe(135_000)
    expect(statement.initialBalanceCents).toBe(100_000)
  })
})

function tx(partial: Partial<Transaction>): Transaction {
  return {
    id: Math.random().toString(36).slice(2),
    profileId: 'p1',
    type: 'expense',
    amountCents: 5_000,
    date: '2026-12-02',
    accountId: 'acc1',
    description: 'Manual',
    tags: [],
    status: 'paid',
    origin: 'manual',
    createdAt: '2026-12-02T00:00:00Z',
    updatedAt: '2026-12-02T00:00:00Z',
    ...partial,
  }
}

const pixLine: ParsedLine = {
  date: '2026-12-02',
  statementDate: '2026-12-02',
  type: 'expense',
  amountCents: 5_000,
  description: 'DEBITO PIX - Pagamento Externo Pix',
}

describe('deduplicação por ocorrência', () => {
  it('dois Pix idênticos entram na 1ª vez e nenhum na 2ª', () => {
    const first = classifyLines('acc1', [pixLine, pixLine], [])
    expect(first.map((l) => l.classification)).toEqual(['new', 'new'])

    const fingerprint = lineFingerprint('acc1', pixLine)
    const existing = [
      tx({ origin: 'imported', fingerprint }),
      tx({ origin: 'imported', fingerprint }),
    ]
    const second = classifyLines('acc1', [pixLine, pixLine], existing)
    expect(second.map((l) => l.classification)).toEqual([
      'duplicate',
      'duplicate',
    ])

    // Extrato com uma terceira ocorrência: só ela é nova.
    const third = classifyLines('acc1', [pixLine, pixLine, pixLine], existing)
    expect(third.map((l) => l.classification)).toEqual([
      'duplicate',
      'duplicate',
      'new',
    ])
  })

  it('lançamento manual equivalente vira duvidoso', () => {
    const manual = tx({ description: 'Pix para fulano' })
    const result = classifyLines('acc1', [pixLine], [manual])
    expect(result[0].classification).toBe('doubtful')
    expect(result[0].manualMatchId).toBe(manual.id)
  })

  it('mesmo lançamento em outro formato (documento/FITID diferente) é duplicado', () => {
    // CSV gravou com documento; OFX do mesmo lançamento vem sem documento.
    const fromCsv = tx({
      origin: 'imported',
      fingerprint: lineFingerprint('acc1', { ...pixLine, documentId: '111222' }),
      documentId: '111222',
      description: pixLine.description,
      originalDescription: pixLine.description,
      statementDate: pixLine.statementDate,
    })
    const fromOfx = classifyLines('acc1', [pixLine], [fromCsv])
    expect(fromOfx[0].classification).toBe('duplicate')
  })

  it('outro formato com descrição um pouco diferente vira duvidoso', () => {
    const fromCsv = tx({
      origin: 'imported',
      fingerprint: 'outra-identidade',
      description: 'CARTAO DEBITO - SUPERMERCADO EXEMPLO',
      originalDescription: 'CARTAO DEBITO - SUPERMERCADO EXEMPLO',
      statementDate: '2026-12-02',
      amountCents: 15_000,
    })
    const line: ParsedLine = {
      date: '2026-12-02',
      statementDate: '2026-12-02',
      type: 'expense',
      amountCents: 15_000,
      description: 'CARTAO DEBITO - SUPERMERCADO EXEMPLO LTDA',
    }
    const result = classifyLines('acc1', [line], [fromCsv])
    expect(result[0].classification).toBe('doubtful')
    expect(result[0].doubtfulReason).toBe('cross-format')
    expect(result[0].existingMatchId).toBe(fromCsv.id)
  })

  it('já importado com sinal trocado vira duvidoso para corrigir, sem duplicar', () => {
    const inverted = tx({
      origin: 'imported',
      type: 'income',
      fingerprint: lineFingerprint('acc1', { ...pixLine, type: 'income' }),
      description: pixLine.description,
      originalDescription: pixLine.description,
      statementDate: pixLine.statementDate,
    })
    const result = classifyLines('acc1', [pixLine], [inverted])
    expect(result[0].classification).toBe('doubtful')
    expect(result[0].doubtfulReason).toBe('sign-mismatch')
    expect(result[0].existingMatchId).toBe(inverted.id)
  })

  it('dois idênticos legítimos: um já importado em outro formato, o outro é novo', () => {
    const existing = tx({
      origin: 'imported',
      fingerprint: lineFingerprint('acc1', { ...pixLine, documentId: '999' }),
      description: pixLine.description,
      originalDescription: pixLine.description,
      statementDate: pixLine.statementDate,
    })
    const result = classifyLines('acc1', [pixLine, pixLine], [existing])
    expect(result.map((l) => l.classification)).toEqual(['duplicate', 'new'])
  })

  it('limpeza: grupo duplicado mantém o categorizado e lista a cópia', () => {
    const categorized = tx({
      origin: 'imported',
      fingerprint: 'csv',
      categoryId: 'mercado',
      description: pixLine.description,
      originalDescription: pixLine.description,
      statementDate: pixLine.statementDate,
    })
    const copy = tx({
      origin: 'imported',
      fingerprint: 'ofx',
      description: pixLine.description,
      originalDescription: pixLine.description,
      statementDate: pixLine.statementDate,
      needsReview: true,
    })
    const groups = findDuplicateGroups('acc1', [copy, categorized])
    expect(groups).toHaveLength(1)
    expect(groups[0].keeper.id).toBe(categorized.id)
    expect(groups[0].candidates.map((c) => c.id)).toEqual([copy.id])
  })

  it('impressão digital é estável entre CSV e PDF do mesmo lançamento', () => {
    const csv = parseAilosCsv(CSV_FIXTURE).lines[0]
    const pdf = parseAilosPdfText(PDF_ROWS).lines[0]
    // Descrições diferem no hífen; normalização iguala. Documento igual.
    expect(normalizeForCompare(csv.description)).toBe(
      normalizeForCompare(pdf.description),
    )
    expect(lineFingerprint('acc1', csv)).toBe(lineFingerprint('acc1', pdf))
  })
})

function normalizeForCompare(text: string): string {
  return text.toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim()
}

describe('categorização', () => {
  const categories = [
    { id: 'mercado', name: 'Alimentação (mercado)', kind: 'expense', archived: false },
    { id: 'outros', name: 'Outros', kind: 'expense', archived: false },
  ]

  it('regra genérica sugere mercado; Pix genérico fica a revisar', () => {
    const card: ParsedLine = {
      ...pixLine,
      description: 'CARTAO DEBITO - SUPERMERCADO EXEMPLO',
    }
    expect(suggestCategoryId(card, [], categories)).toBe('mercado')
    expect(isGenericPix(pixLine.description)).toBe(true)
    expect(suggestCategoryId(pixLine, [], categories)).toBeUndefined()
  })

  it('regra aprendida tem prioridade sobre a genérica', () => {
    const card: ParsedLine = {
      ...pixLine,
      description: 'CARTAO DEBITO - SUPERMERCADO EXEMPLO',
    }
    const learned = [
      { pattern: 'SUPERMERCADO EXEMPLO', categoryId: 'outros', kind: 'expense' as const },
    ]
    expect(suggestCategoryId(card, learned, categories)).toBe('outros')
  })
})

/** Fixture fictícia OFX 1.02 SGML (estrutura do Nubank) — nenhum dado real. */
const OFX_FIXTURE = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
SECURITY:NONE
ENCODING:UTF-8
CHARSET:NONE
COMPRESSION:NONE
OLDFILEUID:NONE
NEWFILEUID:NONE

<OFX><SIGNONMSGSRSV1><SONRS><STATUS><CODE>0<SEVERITY>INFO</STATUS><DTSERVER>20261228120000[-3:BRT]<LANGUAGE>POR<FI><ORG>Banco Exemplo<FID>0001</FI></SONRS></SIGNONMSGSRSV1><BANKMSGSRSV1><STMTTRNRS><TRNUID>1<STATUS><CODE>0<SEVERITY>INFO</STATUS><STMTRS><CURDEF>BRL<BANKACCTFROM><BANKID>0001<BRANCHID>1<ACCTID>12345678<ACCTTYPE>CHECKING</BANKACCTFROM><BANKTRANLIST><DTSTART>20261201000000[-3:BRT]<DTEND>20261228235959[-3:BRT]
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261202103000[-3:BRT]<TRNAMT>500.00<FITID>fit-exemplo-1<MEMO>Transferência recebida pelo Pix - PESSOA EXEMPLO - 000.000.000-00 - BANCO EXEMPLO</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261203141500[-3:BRT]<TRNAMT>-150.25<FITID>fit-exemplo-2<MEMO>Compra no débito - SUPERMERCADO EXEMPLO</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261204120000[-3:BRT]<TRNAMT>-50.00<FITID>fit-exemplo-3<MEMO>Transferência enviada pelo Pix</STMTTRN>
</BANKTRANLIST><LEDGERBAL><BALAMT>1299.75<DTASOF>20261228235959[-3:BRT]</LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`

describe('parse OFX (Nubank e genérico)', () => {
  it('lê SGML: sinal do TRNAMT, FITID estável, período e saldo final', () => {
    const statement = parseOfx(OFX_FIXTURE)
    expect(statement.format).toBe('ofx')
    expect(statement.bankLabel).toContain('Banco Exemplo')
    expect(statement.periodStart).toBe('2026-12-01')
    expect(statement.periodEnd).toBe('2026-12-28')
    expect(statement.finalBalanceCents).toBe(129_975)
    expect(statement.lines).toHaveLength(3)
    expect(statement.lines[0]).toMatchObject({
      type: 'income',
      amountCents: 50_000,
      date: '2026-12-02',
      stableId: 'fit-exemplo-1',
    })
    expect(statement.lines[1]).toMatchObject({
      type: 'expense',
      amountCents: 15_025,
    })
  })

  it('lê OFX 2.x XML com tags fechadas e NAME', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?><OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>BRL</CURDEF><BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261205</DTPOSTED><TRNAMT>-20.00</TRNAMT><FITID>fit-xml-1</FITID><NAME>Padaria Exemplo</NAME></STMTTRN></BANKTRANLIST><LEDGERBAL><BALAMT>80.00</BALAMT></LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`
    const statement = parseOfx(xml)
    expect(statement.lines).toHaveLength(1)
    expect(statement.lines[0].description).toBe('Padaria Exemplo')
    expect(statement.finalBalanceCents).toBe(8_000)
  })

  it('recusa arquivo que não é OFX', () => {
    expect(() => parseOfx('a;b;c')).toThrow(/Não reconheci/)
  })

  it('deduplicação por FITID: mesmo arquivo e período sobreposto não duplicam', () => {
    const statement = parseOfx(OFX_FIXTURE)
    const existing = statement.lines.map((line) =>
      tx({
        origin: 'imported',
        fingerprint: lineFingerprint('acc1', line),
        amountCents: line.amountCents,
        type: line.type,
      }),
    )
    const again = classifyLines('acc1', statement.lines, existing)
    expect(again.map((l) => l.classification)).toEqual([
      'duplicate',
      'duplicate',
      'duplicate',
    ])
    // Período maior: as mesmas 3 + uma nova (FITID novo) = só a nova entra.
    const bigger = parseOfx(
      OFX_FIXTURE.replace(
        '</BANKTRANLIST>',
        '<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261229100000[-3:BRT]<TRNAMT>10.00<FITID>fit-exemplo-4<MEMO>Transferência recebida pelo Pix - OUTRA PESSOA - 111.111.111-11 - BANCO EXEMPLO</STMTTRN></BANKTRANLIST>',
      ),
    )
    const overlap = classifyLines('acc1', bigger.lines, existing)
    expect(overlap.map((l) => l.classification)).toEqual([
      'duplicate',
      'duplicate',
      'duplicate',
      'new',
    ])
    // Mesmo FITID com descrição alterada continua duplicado.
    const renamed = { ...statement.lines[0], description: 'Descrição mudada' }
    expect(classifyLines('acc1', [renamed], existing)[0].classification).toBe(
      'duplicate',
    )
  })

  it('OFX Ailos: TRNAMT sempre positivo, TRNTYPE manda, saldo anterior/final e período por dia', () => {
    // Fixture fictícia na estrutura do OFX da Ailos/Viacredi: BANKINFO com
    // BALAMT (sem LEDGERBAL), uma BANKTRANLIST por dia, primeira linha
    // SALDO ANTERIOR com sinal, valores com vírgula e sempre positivos,
    // FITID vazio ou "0" nas linhas comuns. Nenhum dado real.
    const ailosOfx = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
SECURITY:NONE
ENCODING:USASCII
CHARSET:1252

<OFX>
<BANKMSGSRSV1>
<STMTTRNRS>
<STMTRS>
<BANKACCTFROM>
<ACCTID>00000000</ACCTID>
</BANKACCTFROM>
<BANKINFO>
<HOLDER>PESSOA EXEMPLO</HOLDER>
<BALAMT>1.350,00</BALAMT>
<CREDITLIMIT>2000</CREDITLIMIT>
</BANKINFO>
<BANKTRANLIST>
<DTSTART>20261201</DTSTART>
<DTEND>20261201</DTEND>
<STMTTRN>
<TRNTYPE>CREDIT</TRNTYPE>
<DTPOSTED>20261201000000</DTPOSTED>
<TRNAMT>1.000,00</TRNAMT>
<FITID>0</FITID>
<NAME>SALDO ANTERIOR</NAME>
</STMTTRN>
</BANKTRANLIST>
<BANKTRANLIST>
<DTSTART>20261202</DTSTART>
<DTEND>20261202</DTEND>
<STMTTRN>
<TRNTYPE>DEBIT</TRNTYPE>
<DTPOSTED>20261202101500</DTPOSTED>
<TRNAMT>150,00</TRNAMT>
<FITID></FITID>
<NAME>CARTAO DEBITO - SUPERMERCADO EXEMPLO</NAME>
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT</TRNTYPE>
<DTPOSTED>20261202120000</DTPOSTED>
<TRNAMT>500,00</TRNAMT>
<FITID>1234567890</FITID>
<NAME>CREDITO PIX - Recebimento externo Pix</NAME>
</STMTTRN>
</BANKTRANLIST>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
</OFX>`
    const statement = parseOfx(ailosOfx)
    expect(statement.accountKind).toBe('checking')
    expect(statement.periodStart).toBe('2026-12-01')
    expect(statement.periodEnd).toBe('2026-12-02')
    expect(statement.initialBalanceCents).toBe(100_000)
    expect(statement.finalBalanceCents).toBe(135_000)
    // SALDO ANTERIOR não vira lançamento; débito é saída mesmo positivo.
    expect(statement.lines).toHaveLength(2)
    expect(statement.lines[0]).toMatchObject({
      type: 'expense',
      amountCents: 15_000,
    })
    expect(statement.lines[0].stableId).toBeUndefined()
    expect(statement.lines[1]).toMatchObject({
      type: 'income',
      amountCents: 50_000,
      stableId: '1234567890',
    })
    expect(statementSignCheck(statement)).toBe('ok')
    // Trava: invertendo os tipos, o saldo só fecha invertido de volta.
    const inverted = {
      ...statement,
      lines: statement.lines.map((line) => ({
        ...line,
        type: line.type === 'income' ? ('expense' as const) : ('income' as const),
      })),
    }
    expect(statementSignCheck(inverted)).toBe('inverted')
    expect(
      statementSignCheck({ ...statement, initialBalanceCents: undefined }),
    ).toBe('unknown')
  })

  it('Pix com contraparte gera regra pela contraparte; sem contraparte fica a revisar', () => {
    const statement = parseOfx(OFX_FIXTURE)
    expect(rulePatternFromDescription(statement.lines[0].description)).toBe(
      'PESSOA EXEMPLO',
    )
    expect(isGenericPix(statement.lines[2].description)).toBe(true)
    expect(rulePatternFromDescription(statement.lines[2].description)).toBe(
      'TRANSFERENCIA ENVIADA PELO PIX',
    )
    expect(suggestCategoryId(statement.lines[2], [], [])).toBeUndefined()
  })
})

/** Fixture fictícia de fatura de cartão OFX (envelope CCSTMTRS) — sem dados reais. */
function cardOfx(sign: 1 | -1): string {
  // sign=1: convenção brasileira (compra positiva = devido).
  // sign=-1: spec OFX (compra negativa). TRNTYPE é o mesmo nos dois.
  const v = (n: number) => (sign * n).toFixed(2)
  return `OFXHEADER:100
DATA:OFXSGML
VERSION:102
ENCODING:UTF-8

<OFX><SIGNONMSGSRSV1><SONRS><FI><ORG>Banco Exemplo</FI></SONRS></SIGNONMSGSRSV1><CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS><CURDEF>BRL<CCACCTFROM><ACCTID>0000</CCACCTFROM><BANKTRANLIST><DTSTART>20261201<DTEND>20261228
<CCSTMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261205<TRNAMT>${v(200)}<FITID>card-fit-1<MEMO>SUPERMERCADO EXEMPLO</CCSTMTTRN>
<CCSTMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261206<TRNAMT>${v(50)}<FITID>card-fit-2<MEMO>FARMACIA EXEMPLO</CCSTMTTRN>
<CCSTMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261207<TRNAMT>${v(-30)}<FITID>card-fit-3<MEMO>Estorno - SUPERMERCADO EXEMPLO</CCSTMTTRN>
<CCSTMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261210<TRNAMT>${v(-220)}<FITID>card-fit-4<MEMO>Pagamento recebido</CCSTMTTRN>
</BANKTRANLIST><LEDGERBAL><BALAMT>${v(0)}<DTASOF>20261228</LEDGERBAL></CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1></OFX>`
}

describe('parse OFX de cartão de crédito', () => {
  it.each([1, -1] as const)(
    'envelope CCSTMTRS: compra é despesa, estorno entrada, pagamento baixa fatura (sinal %s)',
    (sign) => {
      const statement = parseOfx(cardOfx(sign))
      expect(statement.accountKind).toBe('credit_card')
      expect(statement.bankLabel).toContain('Fatura do cartão')
      expect(statement.lines).toHaveLength(4)
      expect(statement.lines[0]).toMatchObject({ type: 'expense', amountCents: 20_000, stableId: 'card-fit-1' })
      expect(statement.lines[1]).toMatchObject({ type: 'expense', amountCents: 5_000 })
      expect(statement.lines[2]).toMatchObject({ type: 'income', amountCents: 3_000 })
      expect(statement.lines[2].cardPayment).toBeUndefined()
      expect(statement.lines[3]).toMatchObject({ type: 'income', amountCents: 22_000, cardPayment: true })
      expect(statement.finalBalanceCents).toBe(0)
    },
  )

  it('LEDGERBAL positivo vira fatura em aberto (saldo negativo)', () => {
    const statement = parseOfx(cardOfx(1).replace('<BALAMT>0.00', '<BALAMT>220.00'))
    expect(statement.finalBalanceCents).toBe(-22_000)
  })

  it('pagamento de fatura na conta corrente não é despesa nova', () => {
    const checking = parseOfx(
      `OFXHEADER:100\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>` +
        `<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261210<TRNAMT>-220.00<FITID>chk-1<MEMO>Pagamento de fatura</STMTTRN>` +
        `<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261211<TRNAMT>-90.00<FITID>chk-2<MEMO>Pagamento de boleto - fatura de energia</STMTTRN>` +
        `</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`,
    )
    expect(checking.accountKind).toBe('checking')
    expect(checking.lines[0].cardPayment).toBe(true)
    expect(checking.lines[1].cardPayment).toBeUndefined()
  })
})

/**
 * Fixture fictícia da fatura do cartão Ailos em PDF (células posicionadas,
 * mesma estrutura do arquivo real: resumo + lançamentos em duas colunas) —
 * nenhum dado real.
 */
import {
  looksLikeAilosCardFatura,
  parseAilosCardPdfCells,
  type PdfCell,
} from './import'

function cell(page: number, x: number, y: number, text: string): PdfCell {
  return { page, x, y, text }
}

function ailosFaturaCells(
  closing = '11/12/2026',
  parcela = '02/03',
  total = '= 700,00',
): PdfCell[] {
  return [
    // Página de resumo
    cell(0, 39, 610, 'RESUMO DA FATURA'),
    cell(0, 42, 594, 'DATA DE FECHAMENTO DA FATURA'),
    cell(0, 227, 594, closing),
    cell(0, 42, 575, 'FATURA ANTERIOR'),
    cell(0, 238, 575, '800,00'),
    cell(0, 42, 560, 'PAGAMENTOS RECEBIDOS'),
    cell(0, 234, 560, '- 800,00'),
    cell(0, 42, 468, 'SALDO TOTAL'),
    cell(0, 232, 468, total),
    // Página de lançamentos, coluna esquerda: movimentações + compras
    cell(1, 21, 754, 'LANÇAMENTOS - AILOS MASTERCARD EXEMPLO'),
    cell(1, 303, 732, 'DATA'),
    cell(1, 345, 732, 'DESCRIÇÃO'),
    cell(1, 453, 732, 'CIDADE'),
    cell(1, 507, 732, 'VALOR EM R$'),
    cell(1, 26, 728, 'MOVIMENTAÇÕES DA CONTA'),
    cell(1, 68, 707, 'SALDO ANTERIOR'),
    cell(1, 238, 707, 'R$ 800,00'),
    cell(1, 68, 693, 'ANUIDADE MASTERCARD'),
    cell(1, 26, 689, '01 DEZ'),
    cell(1, 242, 689, 'R$ 20,00'),
    cell(1, 68, 685, '(2026) 01/12'),
    cell(1, 68, 675, 'DESC ANUIDADE POR USO'),
    cell(1, 26, 671, '01 DEZ'),
    cell(1, 243, 671, '-R$ 10,00'),
    cell(1, 68, 667, 'MES'),
    cell(1, 68, 657, 'PAGAMENTO-BOLETO'),
    cell(1, 26, 653, '10 NOV'),
    cell(1, 237, 653, '-R$ 800,00'),
    cell(1, 68, 649, 'INTERNET'),
    cell(1, 26, 614, 'DATA'),
    cell(1, 68, 614, 'DESCRIÇÃO'),
    cell(1, 176, 614, 'CIDADE'),
    cell(1, 230, 614, 'VALOR EM R$'),
    cell(1, 26, 597, 'PESSOA EXEMPLO'),
    cell(1, 246, 597, '1234'),
    // Compra à vista, descrição na linha acima
    cell(1, 68, 580, 'SUPERMERCADO EXEMPLO'),
    cell(1, 26, 576, '05 DEZ'),
    cell(1, 172, 576, 'BLUMENAU'),
    cell(1, 242, 576, 'R$ 300,00'),
    // Compra parcelada: descrição acima, parcela abaixo
    cell(1, 68, 562, 'LOJA EXEMPLO'),
    cell(1, 26, 558, '20 OUT'),
    cell(1, 172, 558, 'BLUMENAU'),
    cell(1, 242, 558, 'R$ 200,00'),
    cell(1, 68, 554, parcela),
    // Compra curta em uma linha, parcela no fim da descrição
    cell(1, 26, 540, '15 NOV'),
    cell(1, 68, 540, 'FARMACIA EXEMPLO          01/02'),
    cell(1, 172, 540, 'BLUMENAU'),
    cell(1, 240, 540, 'R$ 100,00'),
    // Coluna direita: compra + estorno + total
    cell(1, 303, 716, '08 DEZ'),
    cell(1, 345, 716, 'RESTAURANTE EXEMPLO'),
    cell(1, 449, 716, 'BLUMENAU'),
    cell(1, 517, 716, 'R$ 150,00'),
    cell(1, 303, 698, '09 DEZ'),
    cell(1, 345, 698, 'ESTORNO LOJA EXEMPLO'),
    cell(1, 449, 698, 'BLUMENAU'),
    cell(1, 517, 698, '-R$ 60,00'),
    cell(1, 303, 566, 'TOTAL DE PESSOA EXEMPLO'),
    cell(1, 510, 566, 'R$ 700,00'),
    cell(1, 303, 545, 'TOTAL'),
    cell(1, 511, 545, 'R$ 700,00'),
  ]
}

describe('parse fatura do cartão Ailos (PDF)', () => {
  it('detecta fatura × extrato e lê movimentações e compras das duas colunas', () => {
    const cells = ailosFaturaCells()
    expect(looksLikeAilosCardFatura(cells)).toBe(true)
    const statement = parseAilosCardPdfCells(cells)
    expect(statement.format).toBe('ailos-card-pdf')
    expect(statement.accountKind).toBe('credit_card')
    expect(statement.bankLabel).toContain('Fatura do cartão Ailos')
    // SALDO ANTERIOR não é lançamento; total/resumo não viram linhas.
    expect(statement.lines).toHaveLength(8)
    expect(statement.skippedLines).toBe(0)
    expect(statement.periodEnd).toBe('2026-12-11')
    expect(statement.initialBalanceCents).toBe(-80_000)
    expect(statement.finalBalanceCents).toBe(-70_000)

    const byDesc = (part: string) =>
      statement.lines.find((line) => line.description.includes(part))!
    expect(byDesc('ANUIDADE MASTERCARD')).toMatchObject({
      type: 'expense',
      amountCents: 2_000,
      date: '2026-12-01',
    })
    expect(byDesc('DESC ANUIDADE')).toMatchObject({
      type: 'income',
      amountCents: 1_000,
    })
    // Pagamento da fatura anterior: baixa a fatura, não é receita.
    expect(byDesc('PAGAMENTO-BOLETO')).toMatchObject({
      type: 'income',
      amountCents: 80_000,
      cardPayment: true,
      date: '2026-11-10',
    })
    expect(byDesc('SUPERMERCADO')).toMatchObject({
      type: 'expense',
      amountCents: 30_000,
      date: '2026-12-05',
      statementDate: '2026-12-11',
    })
    // Parcela 02/03 de compra de outubro: pertence a dezembro.
    expect(byDesc('LOJA EXEMPLO 02/03')).toMatchObject({
      type: 'expense',
      amountCents: 20_000,
      date: '2026-11-20',
    })
    expect(byDesc('FARMACIA')).toMatchObject({
      type: 'expense',
      amountCents: 10_000,
      date: '2026-11-15',
    })
    expect(byDesc('RESTAURANTE')).toMatchObject({
      type: 'expense',
      amountCents: 15_000,
    })
    // Estorno baixa a fatura sem ser pagamento de fatura.
    const estorno = byDesc('ESTORNO')
    expect(estorno).toMatchObject({ type: 'income', amountCents: 6_000 })
    expect(estorno.cardPayment).toBeUndefined()
  })

  it('reimportar a mesma fatura não duplica; parcela do mês seguinte entra', () => {
    const statement = parseAilosCardPdfCells(ailosFaturaCells())
    const existing = statement.lines.map((line) =>
      tx({
        accountId: 'card1',
        origin: 'imported',
        fingerprint: lineFingerprint('card1', line),
        amountCents: line.amountCents,
        type: line.type,
        date: line.date,
      }),
    )
    const again = classifyLines('card1', statement.lines, existing, {
      manualMatchWindowDays: 45,
    })
    expect(again.every((l) => l.classification === 'duplicate')).toBe(true)

    // Fatura de janeiro: mesma compra, parcela 03/03 — linha nova legítima.
    const next = parseAilosCardPdfCells(
      ailosFaturaCells('11/01/2027', '03/03', '= 200,00'),
    )
    const parcelaNext = next.lines.find((line) =>
      line.description.includes('03/03'),
    )!
    expect(parcelaNext.date).toBe('2026-12-20')
    const classified = classifyLines('card1', [parcelaNext], existing, {
      manualMatchWindowDays: 45,
    })
    expect(classified[0].classification).toBe('new')
  })

  it('compra manual da fatura aberta vira duvidoso para mesclar', () => {
    const statement = parseAilosCardPdfCells(ailosFaturaCells())
    const manual = tx({
      accountId: 'card1',
      description: 'Mercado',
      amountCents: 30_000,
      date: '2026-12-06',
    })
    const result = classifyLines('card1', statement.lines, [manual], {
      manualMatchWindowDays: 45,
    })
    const mercado = result.find((l) =>
      l.line.description.includes('SUPERMERCADO'),
    )!
    expect(mercado.classification).toBe('doubtful')
    expect(mercado.manualMatchId).toBe(manual.id)
  })

  it('regra aprendida ignora o sufixo de parcela', () => {
    expect(rulePatternFromDescription('LOJA EXEMPLO 02/03')).toBe(
      'LOJA EXEMPLO',
    )
  })
})

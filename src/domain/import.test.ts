import { describe, expect, it } from 'vitest'
import {
  classifyLines,
  isGenericPix,
  lineFingerprint,
  parseAilosCsv,
  parseAilosPdfText,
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

/**
 * Domínio da Etapa 4: importação de extratos com deduplicação.
 *
 * Regra central (pedido de Alessandro): importar o extrato do mês inteiro
 * toda semana NÃO pode duplicar valores. Cada linha do extrato ganha uma
 * impressão digital; a comparação é por contagem de ocorrências, para
 * transações idênticas legítimas (dois Pix iguais no dia) entrarem uma vez
 * cada — e nenhuma na reimportação.
 */

import { parseMoneyToCents, type Transaction } from './finance'

export type StatementFormat =
  | 'ailos-csv'
  | 'ailos-pdf'
  | 'ailos-card-pdf'
  | 'ofx'

export interface ParsedLine {
  /** Data real da transação (AAAA-MM-DD) — vira a data do lançamento. */
  date: string
  /** Data em que aparece no extrato (AAAA-MM-DD). */
  statementDate: string
  type: 'income' | 'expense'
  /** Sempre positivo, em centavos. */
  amountCents: number
  description: string
  /** ID do Pix ou documento do cartão, quando o banco fornece. */
  documentId?: string
  /**
   * ID estável e único da transação no banco (FITID do OFX). Quando existe,
   * a deduplicação usa só ele: reimportar o mesmo arquivo — ou um período
   * maior sobreposto — nunca duplica, mesmo se a descrição mudar.
   */
  stableId?: string
  /** Saldo após a linha, quando o formato fornece (PDF). */
  balanceAfterCents?: number
  /**
   * Pagamento de fatura de cartão: no extrato do cartão vem como crédito
   * (baixa a fatura) e no da conta corrente como débito (sai da conta).
   * Não é receita nem despesa — a despesa já foi contada na compra.
   */
  cardPayment?: boolean
}

export interface ParsedStatement {
  format: StatementFormat
  bankLabel: string
  /** 'credit_card' quando o arquivo é fatura/extrato de cartão (OFX CCSTMTRS). */
  accountKind?: 'checking' | 'credit_card'
  periodStart?: string
  periodEnd?: string
  initialBalanceCents?: number
  finalBalanceCents?: number
  lines: ParsedLine[]
  /** Linhas que não puderam ser interpretadas (contagem, para aviso honesto). */
  skippedLines: number
}

/** Normaliza descrição para comparação: maiúsculas, sem acento, espaços únicos. */
export function normalizeDescription(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
}

/**
 * Impressão digital da linha na conta de destino. Usa a data do extrato
 * (estável entre CSV e PDF do mesmo período), valor, tipo, descrição
 * normalizada e documento/ID quando existe.
 */
export function lineFingerprint(accountId: string, line: ParsedLine): string {
  if (line.stableId) return [accountId, 'fitid', line.stableId].join('|')
  return [
    accountId,
    line.statementDate,
    line.type,
    String(line.amountCents),
    normalizeDescription(line.description),
    line.documentId ?? '',
  ].join('|')
}

/**
 * Impressão digital secundária: mesma conta, data do extrato, valor
 * absoluto e descrição normalizada — SEM tipo/sinal e SEM documento/ID.
 * Existe porque a identidade principal muda entre formatos do mesmo banco
 * (CSV traz documento, OFX da Ailos traz FITID vazio/0) e porque uma
 * importação antiga com sinais trocados gravou o tipo invertido: nos dois
 * casos a principal não casa e a reimportação duplicava. A secundária só
 * é comparada por contagem de ocorrências contra lançamentos já
 * importados, então dois Pix idênticos legítimos continuam sendo dois.
 */
export function lineSecondaryFingerprint(
  accountId: string,
  line: ParsedLine,
): string {
  return [
    accountId,
    'sec',
    line.statementDate,
    String(line.amountCents),
    normalizeDescription(line.description),
  ].join('|')
}

/** Secundária de um lançamento já gravado (descrição original do banco). */
export function transactionSecondaryFingerprint(tx: Transaction): string {
  return [
    tx.accountId,
    'sec',
    tx.statementDate ?? tx.date,
    String(tx.amountCents),
    normalizeDescription(tx.originalDescription ?? tx.description),
  ].join('|')
}

function brDateToISO(text: string): string | null {
  const match = text.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})/)
  if (!match) return null
  return `${match[3]}-${match[2]}-${match[1]}`
}

function isoDatePart(text: string): string | null {
  const match = text.trim().match(/^(\d{4}-\d{2}-\d{2})/)
  return match ? match[1] : null
}

/** Divide uma linha CSV por ';' respeitando aspas simples do formato. */
export function splitCsvLine(line: string): string[] {
  const fields: string[] = []
  let current = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (quoted) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          current += '"'
          i++
        } else quoted = false
      } else current += char
    } else if (char === '"') quoted = true
    else if (char === ';') {
      fields.push(current)
      current = ''
    } else current += char
  }
  fields.push(current)
  return fields.map((field) => field.trim())
}

/**
 * Interpreta o CSV da Ailos/Viacredi: cabeçalho com saldo/limite, blocos por
 * dia com saldo do dia e colunas
 * ID;Titulo;Valor;Tipo;Data;Documento;Protocolo;TipoComprovante;
 * TipoTransacao;ComprovantePix;DataTransacao.
 */
export function parseAilosCsv(text: string): ParsedStatement {
  const rawLines = text.replace(/^﻿/, '').split(/\r?\n/)
  const lines: ParsedLine[] = []
  let skipped = 0
  let finalBalanceCents: number | undefined
  let initialBalanceCents: number | undefined
  let inTable = false
  let lastDayBalance: number | undefined

  for (const raw of rawLines) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    const fields = splitCsvLine(trimmed)
    const first = normalizeDescription(fields[0] ?? '')

    if (first === 'SALDO' && fields.length >= 2 && finalBalanceCents === undefined) {
      // Linha "Saldo;-232,77;Limite;2000" do cabeçalho.
      const value = parseMoneyToCents(fields[1])
      if (value !== null) finalBalanceCents = value
      continue
    }
    if (first.startsWith('DATA DO EXTRATO')) {
      const saldoIndex = fields.findIndex(
        (field) => normalizeDescription(field) === 'SALDO',
      )
      if (saldoIndex >= 0 && fields[saldoIndex + 1]) {
        const value = parseMoneyToCents(fields[saldoIndex + 1])
        if (value !== null) {
          if (initialBalanceCents === undefined) initialBalanceCents = value
          lastDayBalance = value
        }
      }
      inTable = false
      continue
    }
    if (first === 'ID' && normalizeDescription(fields[1] ?? '') === 'TITULO') {
      inTable = true
      continue
    }
    if (!inTable) continue

    const [id, title, valueText, kind, dateText, document] = fields
    const dataTransacao = fields[10]
    if (!title || normalizeDescription(title) === 'SALDO ANTERIOR') continue
    const amount = parseMoneyToCents(valueText ?? '')
    const statementDate = brDateToISO(dateText ?? '')
    const kindNorm = normalizeDescription(kind ?? '')
    if (amount === null || amount === 0 || !statementDate) {
      skipped++
      continue
    }
    if (kindNorm !== 'CREDITO' && kindNorm !== 'DEBITO') {
      skipped++
      continue
    }
    lines.push({
      date: isoDatePart(dataTransacao ?? '') ?? statementDate,
      statementDate,
      type: kindNorm === 'CREDITO' ? 'income' : 'expense',
      amountCents: Math.abs(amount),
      description: title.trim(),
      documentId: (id || document || '').trim() || undefined,
      cardPayment:
        kindNorm === 'DEBITO' && isCardPaymentDescription(title)
          ? true
          : undefined,
    })
  }

  if (lines.length === 0) {
    throw new Error(
      'Não reconheci lançamentos neste arquivo. Confira se é o extrato CSV da Ailos/Viacredi.',
    )
  }
  const statementDates = lines.map((line) => line.statementDate).sort()
  return {
    format: 'ailos-csv',
    bankLabel: 'Ailos/Viacredi (CSV)',
    periodStart: statementDates[0],
    periodEnd: statementDates[statementDates.length - 1],
    initialBalanceCents,
    finalBalanceCents: finalBalanceCents ?? lastDayBalance,
    lines,
    skippedLines: skipped,
  }
}

/** Valor de uma tag-folha OFX, em SGML (sem fechamento) ou XML (com). */
function ofxTagValue(block: string, tag: string): string | undefined {
  const match = block.match(new RegExp(`<${tag}>([^<]*)`, 'i'))
  if (!match) return undefined
  const value = match[1]
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .trim()
  return value || undefined
}

/** Data OFX AAAAMMDD[HHMMSS][.fff][fuso] -> AAAA-MM-DD (data do banco). */
function ofxDateToISO(text: string | undefined): string | null {
  const match = (text ?? '').trim().match(/^(\d{4})(\d{2})(\d{2})/)
  if (!match) return null
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  return `${match[1]}-${match[2]}-${match[3]}`
}

/** O texto parece um arquivo OFX (cabeçalho SGML ou tag raiz)? */
export function looksLikeOfx(text: string): boolean {
  return /OFXHEADER\s*:/i.test(text.slice(0, 512)) || /<OFX[\s>]/i.test(text)
}

/**
 * A descrição é de pagamento de fatura de cartão? Ex.: "Pagamento de
 * fatura", "Pagamento recebido" (só no extrato do cartão), "PGTO FATURA".
 * Cuidado para não pegar "pagamento de boleto - fatura de energia".
 */
export function isCardPaymentDescription(
  description: string,
  inCardStatement = false,
): boolean {
  const normalized = normalizeDescription(description)
  if (
    /^PAGAMENTO (DE |DA )?FATURA( DO CARTAO| CARTAO)?( .*)?$/.test(normalized) ||
    /^PGTO FATURA\b/.test(normalized) ||
    /^PAGAMENTO CARTAO( DE CREDITO)?\b/.test(normalized) ||
    normalized.includes('PAGAMENTO DE FATURA DO CARTAO')
  ) {
    return true
  }
  // No extrato do cartão, "pagamento recebido" é o pagamento da fatura.
  return inCardStatement && /^PAGAMENTO RECEBIDO\b/.test(normalized)
}

/**
 * Interpreta extrato OFX (1.x SGML, como o do Nubank, ou 2.x XML):
 * STMTTRN com TRNTYPE/DTPOSTED/TRNAMT/FITID/MEMO/NAME, saldo final em
 * LEDGERBAL/BALAMT e período em DTSTART/DTEND. O FITID vira o ID estável
 * de deduplicação. Genérico para outros bancos que exportam OFX.
 *
 * Cartão de crédito: envelope CREDITCARDMSGSRSV1/CCSTMTRS com CCSTMTTRN.
 * O sinal do TRNAMT varia por emissor (no Brasil a compra costuma vir
 * positiva, como valor devido; na spec OFX vem negativa), então no cartão
 * quem manda é o TRNTYPE: DEBIT/POS/FEE = compra (despesa na fatura),
 * CREDIT = estorno ou pagamento da fatura (baixa a fatura). O saldo final
 * (LEDGERBAL) vira negativo = fatura em aberto, como no saldo da conta
 * cartão do app.
 *
 * Conta corrente: o TRNTYPE também manda. Há emissor (OFX da Ailos/
 * Viacredi, conferido em arquivo real em 30/12/2026) que traz o TRNAMT
 * sempre positivo, com vírgula decimal, uma BANKTRANLIST por dia, a
 * primeira linha sendo "SALDO ANTERIOR" (não é lançamento: é o saldo
 * inicial, com sinal) e o saldo final em BANKINFO/BALAMT, sem LEDGERBAL.
 * Usar o sinal do TRNAMT ali importava débito como entrada. No Nubank o
 * TRNAMT já vem com sinal coerente com o TRNTYPE, então a regra pelo
 * TRNTYPE vale para os dois. Sem TRNTYPE reconhecível, vale o sinal.
 */
export function parseOfx(text: string): ParsedStatement {
  if (!looksLikeOfx(text)) {
    throw new Error(
      'Não reconheci este arquivo como OFX. Confira se é o extrato .ofx do banco.',
    )
  }
  const isCard =
    /<CREDITCARDMSGSRSV1[\s>]/i.test(text) ||
    /<CCSTMTRS[\s>]/i.test(text) ||
    /<CCACCTFROM[\s>]/i.test(text) ||
    /<CCSTMTTRN[\s>]/i.test(text)
  const lines: ParsedLine[] = []
  let skipped = 0
  let initialBalanceCents: number | undefined
  const blocks = text.split(/<(?:CC)?STMTTRN>/i).slice(1)
  for (const rawBlock of blocks) {
    const block = rawBlock.split(/<\/(?:CC)?STMTTRN>|<(?:CC)?STMTTRN>/i)[0]
    const amount = parseMoneyToCents(ofxTagValue(block, 'TRNAMT') ?? '')
    const date = ofxDateToISO(ofxTagValue(block, 'DTPOSTED'))
    if (amount === null || !date) {
      skipped++
      continue
    }
    const memo = ofxTagValue(block, 'MEMO')
    const name = ofxTagValue(block, 'NAME')
    const description =
      memo && name && !memo.toUpperCase().includes(name.toUpperCase())
        ? `${memo} - ${name}`
        : (memo ?? name ?? 'Lançamento do extrato')
    if (
      !isCard &&
      /^(SALDO ANTERIOR|SALDO INICIAL)$/.test(normalizeDescription(description))
    ) {
      // Linha de saldo, não lançamento: o valor (com sinal) é o saldo
      // inicial do período, usado na conferência de sinais/saldo.
      if (initialBalanceCents === undefined) initialBalanceCents = amount
      continue
    }
    if (amount === 0) {
      skipped++
      continue
    }
    const rawFitid = ofxTagValue(block, 'FITID')
    // FITID vazio ou "0" não identifica nada: sem ID estável, a
    // deduplicação cai na impressão digital completa da linha.
    const fitid = rawFitid && rawFitid !== '0' ? rawFitid : undefined
    const trnType = (ofxTagValue(block, 'TRNTYPE') ?? '').toUpperCase()
    let type: 'income' | 'expense'
    let cardPayment = false
    if (isCard) {
      // No cartão o TRNTYPE manda (o sinal do TRNAMT varia por emissor).
      if (['DEBIT', 'POS', 'FEE', 'SRVCHG', 'DIRECTDEBIT', 'REPEATPMT', 'CHECK', 'ATM'].includes(trnType)) {
        type = 'expense' // compra/tarifa: aumenta a fatura
      } else if (['CREDIT', 'DEP', 'DIRECTDEP', 'INT', 'DIV'].includes(trnType)) {
        type = 'income' // estorno ou pagamento: baixa a fatura
      } else if (trnType === 'PAYMENT') {
        type = 'income'
        cardPayment = true
      } else {
        // Sem tipo reconhecível: convenção brasileira (positivo = devido).
        type = amount > 0 ? 'expense' : 'income'
      }
      if (type === 'income' && isCardPaymentDescription(description, true)) {
        cardPayment = true
      }
    } else {
      // Quem manda é o TRNTYPE: há OFX de conta corrente com TRNAMT
      // sempre positivo (débito e crédito), e o sinal sozinho importava
      // débito como entrada. Sem tipo reconhecível, vale o sinal.
      if (
        ['DEBIT', 'POS', 'FEE', 'SRVCHG', 'DIRECTDEBIT', 'REPEATPMT', 'CHECK', 'ATM', 'PAYMENT', 'CASH'].includes(trnType)
      ) {
        type = 'expense'
      } else if (['CREDIT', 'DEP', 'DIRECTDEP', 'INT', 'DIV'].includes(trnType)) {
        type = 'income'
      } else {
        type = amount > 0 ? 'income' : 'expense'
      }
      // "Pagamento de fatura" saindo da conta corrente não é despesa nova.
      if (type === 'expense' && isCardPaymentDescription(description)) {
        cardPayment = true
      }
    }
    lines.push({
      date,
      statementDate: date,
      type,
      amountCents: Math.abs(amount),
      description,
      documentId: fitid,
      stableId: fitid,
      cardPayment: cardPayment || undefined,
    })
  }
  if (lines.length === 0) {
    throw new Error(
      'Não reconheci lançamentos neste OFX. Confira se é o extrato da conta (não o de outro produto).',
    )
  }
  const ledgerBlock = text.split(/<LEDGERBAL>/i)[1] ?? ''
  // Sem LEDGERBAL, alguns emissores trazem o saldo final em BANKINFO.
  const bankInfoBlock =
    text.split(/<BANKINFO>/i)[1]?.split(/<\/BANKINFO>/i)[0] ?? ''
  const ledgerBalance =
    parseMoneyToCents(ofxTagValue(ledgerBlock, 'BALAMT') ?? '') ??
    parseMoneyToCents(ofxTagValue(bankInfoBlock, 'BALAMT') ?? '') ??
    undefined
  // No cartão, o LEDGERBAL é a fatura em aberto: no app, saldo do cartão
  // negativo = fatura a pagar (positivo ou negativo no arquivo, tanto faz).
  const finalBalanceCents =
    ledgerBalance === undefined
      ? undefined
      : isCard
        ? 0 - Math.abs(ledgerBalance)
        : ledgerBalance
  const dates = lines.map((line) => line.statementDate).sort()
  const org = ofxTagValue(text, 'ORG')
  // Pode haver uma BANKTRANLIST por dia: o período é o menor DTSTART e o
  // maior DTEND do arquivo, não o primeiro par que aparece.
  const allDates = (tag: string) =>
    [...text.matchAll(new RegExp(`<${tag}>([^<]*)`, 'gi'))]
      .map((match) => ofxDateToISO(match[1]))
      .filter((value): value is string => value !== null)
      .sort()
  const starts = allDates('DTSTART')
  const ends = allDates('DTEND')
  return {
    format: 'ofx',
    bankLabel: isCard
      ? org
        ? `Fatura do cartão OFX — ${org}`
        : 'Fatura do cartão OFX'
      : org
        ? `Extrato OFX — ${org}`
        : 'Extrato OFX',
    accountKind: isCard ? 'credit_card' : 'checking',
    periodStart: starts[0] ?? dates[0],
    periodEnd: ends[ends.length - 1] ?? dates[dates.length - 1],
    initialBalanceCents,
    finalBalanceCents,
    lines,
    skippedLines: skipped,
  }
}

/**
 * Trava de sinais pela conferência de saldo: quando o arquivo traz saldo
 * inicial e final, saldo inicial + entradas − saídas tem que fechar no
 * saldo final. Se só fecha invertendo todos os sinais, os sinais estão
 * trocados ('inverted') e a prévia deve alertar/bloquear em vez de
 * importar invertido em silêncio. Sem os dois saldos, 'unknown'.
 */
export function statementSignCheck(
  statement: ParsedStatement,
): 'ok' | 'inverted' | 'divergent' | 'unknown' {
  const { initialBalanceCents, finalBalanceCents } = statement
  if (initialBalanceCents === undefined || finalBalanceCents === undefined) {
    return 'unknown'
  }
  const net = statement.lines.reduce(
    (sum, line) =>
      sum + (line.type === 'income' ? line.amountCents : -line.amountCents),
    0,
  )
  if (initialBalanceCents + net === finalBalanceCents) return 'ok'
  if (net !== 0 && initialBalanceCents - net === finalBalanceCents) {
    return 'inverted'
  }
  return 'divergent'
}

/**
 * Interpreta as linhas de texto já extraídas do PDF da Ailos/Viacredi.
 * Cada linha da tabela: data | descrição | documento | valor | saldo,
 * com valor sem sinal — o sinal vem da variação do saldo.
 */
export function parseAilosPdfText(rows: string[]): ParsedStatement {
  const lines: ParsedLine[] = []
  let skipped = 0
  let initialBalanceCents: number | undefined
  let finalBalanceCents: number | undefined
  let previousBalance: number | undefined

  const moneyPattern = /-?\d{1,3}(?:\.\d{3})*,\d{2}|-?\d+,\d{2}/g

  for (const row of rows) {
    const text = row.replace(/\s+/g, ' ').trim()
    if (!text) continue
    const upper = normalizeDescription(text)

    const initialMatch = text.match(/Saldo inicial[^R$]*R\$\s*(-?[\d.,]+)/i)
    if (initialMatch) {
      const value = parseMoneyToCents(initialMatch[1])
      if (value !== null) {
        initialBalanceCents = value
        previousBalance = value
      }
    }
    const finalMatch = text.match(/Saldo final[^R$]*R\$\s*(-?[\d.,]+)/i)
    if (finalMatch) {
      const value = parseMoneyToCents(finalMatch[1])
      if (value !== null) finalBalanceCents = value
    }

    const dateMatch = text.match(/^(\d{2}\/\d{2}\/\d{4})\s+(.+)$/)
    if (!dateMatch) continue
    const statementDate = brDateToISO(dateMatch[1])
    if (!statementDate) continue
    const rest = dateMatch[2]
    if (normalizeDescription(rest).startsWith('SALDO ANTERIOR')) {
      const monies = rest.match(moneyPattern)
      if (monies?.length) {
        const value = parseMoneyToCents(monies[monies.length - 1])
        if (value !== null) {
          previousBalance = value
          if (initialBalanceCents === undefined) initialBalanceCents = value
        }
      }
      continue
    }
    const monies = [...rest.matchAll(moneyPattern)]
    if (monies.length < 2) {
      skipped++
      continue
    }
    const balanceText = monies[monies.length - 1][0]
    const valueText = monies[monies.length - 2][0]
    const balanceAfter = parseMoneyToCents(balanceText)
    const amount = parseMoneyToCents(valueText)
    if (balanceAfter === null || amount === null || amount === 0) {
      skipped++
      continue
    }
    // Descrição + documento: tudo antes do valor.
    const beforeValue = rest.slice(0, monies[monies.length - 2].index).trim()
    const docMatch = beforeValue.match(/^(.*?)\s+([\d][\d.\s]{2,}\d)$/)
    const description = (docMatch ? docMatch[1] : beforeValue).trim()
    const documentId = docMatch
      ? docMatch[2].replace(/[\s.]/g, '')
      : undefined
    if (!description) {
      skipped++
      continue
    }
    let type: 'income' | 'expense'
    if (previousBalance !== undefined) {
      type = balanceAfter >= previousBalance ? 'income' : 'expense'
    } else {
      // Sem saldo anterior conhecido, usa o prefixo da descrição.
      type = /^(CREDITO|DEVOLUCAO)/.test(upper) ? 'income' : 'expense'
    }
    previousBalance = balanceAfter
    lines.push({
      date: statementDate,
      statementDate,
      type,
      amountCents: Math.abs(amount),
      description,
      documentId,
      balanceAfterCents: balanceAfter,
      cardPayment:
        type === 'expense' && isCardPaymentDescription(description)
          ? true
          : undefined,
    })
  }

  if (lines.length === 0) {
    throw new Error(
      'Não reconheci lançamentos neste PDF. Confira se é o extrato da Ailos/Viacredi — ou importe o CSV, que é mais confiável.',
    )
  }
  const statementDates = lines.map((line) => line.statementDate).sort()
  return {
    format: 'ailos-pdf',
    bankLabel: 'Ailos/Viacredi (PDF)',
    periodStart: statementDates[0],
    periodEnd: statementDates[statementDates.length - 1],
    initialBalanceCents,
    finalBalanceCents:
      finalBalanceCents ?? lines[lines.length - 1].balanceAfterCents,
    lines,
    skippedLines: skipped,
  }
}

/** Célula de texto posicionada extraída de um PDF (origem inferior esquerda). */
export interface PdfCell {
  page: number
  x: number
  y: number
  text: string
}

function unescapePdfString(text: string): string {
  return text
    .replace(/\\([0-7]{1,3})/g, (_, octal: string) =>
      String.fromCharCode(parseInt(octal, 8)),
    )
    .replace(/\\n/g, ' ')
    .replace(/\\r/g, ' ')
    .replace(/\\t/g, ' ')
    .replace(/\\([()\\])/g, '$1')
}

/**
 * Extrai células de texto posicionadas de um PDF simples (streams
 * FlateDecode), sem biblioteca externa: usa DecompressionStream do
 * navegador. Aceita os dois jeitos que a Ailos gera:
 * - extrato da conta corrente: células com `x y Td (texto) Tj`;
 * - fatura do cartão: posição com `1 0 0 1 x y Tm` e `(texto)Tj`
 *   (sem espaço antes do Tj), em duas colunas de lançamentos.
 * Também aceita arrays `[(...)-10(...)]TJ`. Retorna null quando o PDF
 * não segue esse padrão.
 */
export async function extractPdfCells(
  buffer: ArrayBuffer,
): Promise<PdfCell[] | null> {
  const bytes = new Uint8Array(buffer)
  const latin1 = new TextDecoder('iso-8859-1').decode(bytes)
  if (!latin1.startsWith('%PDF')) return null
  const cells: PdfCell[] = []
  const streamPattern = /(?<!end)stream\r?\n/g
  let match: RegExpExecArray | null
  let page = 0
  while ((match = streamPattern.exec(latin1)) !== null) {
    const start = match.index + match[0].length
    const end = latin1.indexOf('endstream', start)
    if (end < 0) break
    let rawEnd = end
    while (rawEnd > start && (bytes[rawEnd - 1] === 10 || bytes[rawEnd - 1] === 13)) {
      rawEnd--
    }
    const raw = bytes.slice(start, rawEnd)
    let content: string | null = null
    try {
      const source = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(raw)
          controller.close()
        },
      })
      const stream = source.pipeThrough(
        new DecompressionStream('deflate') as ReadableWritablePair<
          Uint8Array,
          Uint8Array
        >,
      )
      const inflated = await new Response(stream).arrayBuffer()
      content = new TextDecoder('windows-1252').decode(inflated)
    } catch {
      // Stream não comprimido ou outro filtro: tenta como texto puro.
      content = new TextDecoder('windows-1252').decode(raw)
    }
    if (!content.includes('Tj') && !content.includes('TJ')) continue
    const tokenPattern =
      /(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+Tm|(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+Td|\[((?:\\.|[^\]])*)\]\s*TJ|\(((?:\\.|[^\\()])*)\)\s*Tj/g
    let x: number | undefined
    let y: number | undefined
    let foundInStream = false
    let token: RegExpExecArray | null
    while ((token = tokenPattern.exec(content)) !== null) {
      if (token[5] !== undefined) {
        // Tm: a b c d e f — posição é (e, f).
        x = Number(token[5])
        y = Number(token[6])
      } else if (token[7] !== undefined) {
        x = Number(token[7])
        y = Number(token[8])
      } else {
        const rawText =
          token[9] !== undefined
            ? [...token[9].matchAll(/\(((?:\\.|[^\\()])*)\)/g)]
                .map((part) => unescapePdfString(part[1]))
                .join('')
            : unescapePdfString(token[10] ?? '')
        const text = rawText.trim()
        if (text && x !== undefined && y !== undefined) {
          cells.push({ page, x, y, text })
          foundInStream = true
        }
      }
    }
    if (foundInStream) page++
  }
  return cells.length > 0 ? cells : null
}

/** Agrupa células em linhas de texto (mesma página e altura, ordenadas por x). */
export function pdfCellsToRows(cells: PdfCell[]): string[] {
  const rows: string[] = []
  const pages = [...new Set(cells.map((cell) => cell.page))].sort(
    (a, b) => a - b,
  )
  for (const page of pages) {
    const byY = new Map<number, PdfCell[]>()
    for (const cell of cells.filter((item) => item.page === page)) {
      const key = Math.round(cell.y * 2) / 2
      const group = byY.get(key) ?? []
      group.push(cell)
      byY.set(key, group)
    }
    for (const y of [...byY.keys()].sort((a, b) => b - a)) {
      const group = (byY.get(y) ?? []).sort((a, b) => a.x - b.x)
      rows.push(group.map((item) => item.text).join(' '))
    }
  }
  return rows
}

/** Linhas de texto de um PDF simples (extrato da conta corrente). */
export async function extractPdfTextRows(
  buffer: ArrayBuffer,
): Promise<string[] | null> {
  const cells = await extractPdfCells(buffer)
  return cells ? pdfCellsToRows(cells) : null
}

// ------------------------------------------- fatura do cartão Ailos (PDF)

const MONTH_ABBREV: Record<string, number> = {
  JAN: 1, FEV: 2, MAR: 3, ABR: 4, MAI: 5, JUN: 6,
  JUL: 7, AGO: 8, SET: 9, OUT: 10, NOV: 11, DEZ: 12,
}

/** O PDF é a fatura do cartão Ailos (e não o extrato da conta corrente)? */
export function looksLikeAilosCardFatura(cells: PdfCell[]): boolean {
  const texts = cells.map((cell) => normalizeDescription(cell.text))
  return (
    texts.some((text) => text.startsWith('LANCAMENTOS - AILOS')) ||
    (texts.includes('RESUMO DA FATURA') &&
      texts.includes('MOVIMENTACOES DA CONTA'))
  )
}

function addMonthsISO(iso: string, months: number): string {
  const [year, month, day] = iso.split('-').map(Number)
  const total = year * 12 + (month - 1) + months
  const newYear = Math.floor(total / 12)
  const newMonth = (total % 12) + 1
  const lastDay = new Date(newYear, newMonth, 0).getDate()
  const newDay = Math.min(day, lastDay)
  return `${newYear}-${String(newMonth).padStart(2, '0')}-${String(newDay).padStart(2, '0')}`
}

/**
 * Interpreta a fatura do cartão Ailos em PDF (único arquivo que o app da
 * Ailos gera para o cartão), a partir das células posicionadas:
 * - página de resumo: fechamento, fatura anterior e saldo total;
 * - página de lançamentos em DUAS colunas: "MOVIMENTAÇÕES DA CONTA"
 *   (anuidade, desconto, pagamento da fatura anterior, encargos) e as
 *   compras do titular (data `DD MMM` da compra original, descrição com
 *   parcela `i/N` quando parcelada, cidade e valor em R$ já convertido).
 * Valor negativo = crédito (estorno/desconto/pagamento); positivo =
 * despesa que aumenta a fatura. A data não traz o ano: ele é deduzido do
 * fechamento (a parcela i/N pertence ao mês desta fatura, então a data do
 * lançamento é a da compra + (i-1) meses). O total da fatura vira saldo
 * final negativo, como no saldo da conta cartão do app.
 */
export function parseAilosCardPdfCells(cells: PdfCell[]): ParsedStatement {
  const normalized = (cell: PdfCell) => normalizeDescription(cell.text)
  const moneyOf = (text: string): number | null =>
    parseMoneyToCents(text.replace(/[R$=+\s]/g, ''))

  // Valor na mesma linha (mesma página/altura), à direita do rótulo.
  const valueBeside = (label: PdfCell): number | undefined => {
    const candidates = cells
      .filter(
        (cell) =>
          cell.page === label.page &&
          Math.abs(cell.y - label.y) <= 3 &&
          cell.x > label.x + 40 &&
          /[\d.]+,\d{2}/.test(cell.text),
      )
      .sort((a, b) => a.x - b.x)
    for (const candidate of candidates) {
      const value = moneyOf(candidate.text)
      if (value !== null) return Math.abs(value)
    }
    return undefined
  }
  const findLabel = (text: string, maxX = Infinity) =>
    cells.find((cell) => normalized(cell) === text && cell.x < maxX)

  const closingLabel = findLabel('DATA DE FECHAMENTO DA FATURA')
  let closingDate: string | null = null
  if (closingLabel) {
    const dateCell = cells.find(
      (cell) =>
        cell.page === closingLabel.page &&
        Math.abs(cell.y - closingLabel.y) <= 3 &&
        cell.x > closingLabel.x &&
        /^\d{2}\/\d{2}\/\d{4}$/.test(cell.text.trim()),
    )
    if (dateCell) closingDate = brDateToISO(dateCell.text)
  }
  if (!closingDate) {
    // Sem fechamento, usa o vencimento ("DD MMM AAAA") como referência.
    const dueLabel = findLabel('VENCIMENTO')
    const dueCell = dueLabel
      ? cells.find(
          (cell) =>
            cell.page === dueLabel.page &&
            Math.abs(cell.y - dueLabel.y) <= 3 &&
            cell.x > dueLabel.x &&
            /^\d{2} [A-Z]{3} \d{4}$/.test(cell.text.trim()),
        )
      : undefined
    const dueMatch = dueCell?.text.trim().match(/^(\d{2}) ([A-Z]{3}) (\d{4})$/)
    if (dueMatch && MONTH_ABBREV[dueMatch[2]]) {
      closingDate = `${dueMatch[3]}-${String(MONTH_ABBREV[dueMatch[2]]).padStart(2, '0')}-${dueMatch[1]}`
    }
  }
  if (!closingDate) {
    throw new Error(
      'Não reconheci esta fatura do cartão Ailos (faltou a data de fechamento). Confira se é o PDF da fatura gerado pelo app da Ailos.',
    )
  }

  const totalLabel = findLabel('SALDO TOTAL', 300)
  const previousLabel = findLabel('FATURA ANTERIOR', 300)
  const totalCents = totalLabel ? valueBeside(totalLabel) : undefined
  const previousCents = previousLabel
    ? valueBeside(previousLabel)
    : undefined

  // Páginas de lançamentos: têm o título ou o cabeçalho DATA/DESCRIÇÃO.
  const lancamentoPages = new Set(
    cells
      .filter(
        (cell) =>
          normalized(cell).startsWith('LANCAMENTOS - AILOS') ||
          normalized(cell) === 'MOVIMENTACOES DA CONTA',
      )
      .map((cell) => cell.page),
  )
  if (lancamentoPages.size === 0) {
    throw new Error(
      'Não reconheci os lançamentos nesta fatura do cartão Ailos. Confira se é o PDF completo da fatura.',
    )
  }

  const lines: ParsedLine[] = []
  let skipped = 0
  const datePattern = /^(\d{2}) (JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)$/
  const valuePattern = /^-?R\$\s*[\d.]+,\d{2}$/

  for (const page of lancamentoPages) {
    const pageCells = cells.filter((cell) => cell.page === page)
    for (const side of ['left', 'right'] as const) {
      const inColumn = (cell: PdfCell) =>
        side === 'left' ? cell.x < 295 : cell.x >= 295
      const column = pageCells.filter(inColumn)
      // Cabeçalho DATA da coluna separa movimentações (acima) das compras.
      const header = column.find((cell) => normalized(cell) === 'DATA')
      // TOTAL/TOTAL DE encerra a lista da coluna (abaixo é rodapé/propaganda).
      const totalRow = column
        .filter(
          (cell) =>
            normalized(cell) === 'TOTAL' ||
            normalized(cell).startsWith('TOTAL DE '),
        )
        .sort((a, b) => b.y - a.y)[0]
      const dateCells = column.filter((cell) =>
        datePattern.test(cell.text.trim()),
      )
      for (const dateCell of dateCells) {
        if (totalRow && dateCell.y < totalRow.y) continue
        const valueCell = column.find(
          (cell) =>
            Math.abs(cell.y - dateCell.y) <= 2 &&
            valuePattern.test(cell.text.trim()),
        )
        if (!valueCell) {
          skipped++
          continue
        }
        const signed = moneyOf(valueCell.text)
        if (signed === null || signed === 0) {
          skipped++
          continue
        }
        // Descrição: células da coluna de descrição perto da data (a
        // descrição pode vir na linha acima e a parcela/complemento na
        // linha abaixo; em compra curta vem tudo na mesma linha).
        const descMinX = side === 'left' ? 60 : 340
        const descMaxX = side === 'left' ? 170 : 445
        const description = column
          .filter(
            (cell) =>
              cell.x >= descMinX &&
              cell.x < descMaxX &&
              Math.abs(cell.y - dateCell.y) <= 7 &&
              !['DESCRICAO', 'CIDADE', 'DATA'].includes(normalized(cell)),
          )
          .sort((a, b) => b.y - a.y || a.x - b.x)
          .map((cell) => cell.text.replace(/\s+/g, ' ').trim())
          .filter(Boolean)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim()
        if (!description) {
          skipped++
          continue
        }
        const isMovimentacao = header ? dateCell.y > header.y : false
        const [, dayText, monthText] = dateCell.text.trim().match(datePattern)!
        const day = Number(dayText)
        const month = MONTH_ABBREV[monthText]
        // Parcela i/N só desloca a data nas compras: nas movimentações a
        // data já é a da cobrança deste mês (ex.: anuidade 02/12).
        const parcela = isMovimentacao
          ? null
          : description.match(/(\d{1,2})\/(\d{1,2})\s*$/)
        const installment = parcela ? Number(parcela[1]) : 1
        // Ano deduzido: a data (ou a parcela deste mês) é a mais recente
        // possível sem passar do fechamento.
        const closingYear = Number(closingDate.slice(0, 4))
        let date: string | null = null
        for (const year of [closingYear, closingYear - 1, closingYear - 2]) {
          const lastDay = new Date(year, month, 0).getDate()
          const original = `${year}-${String(month).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`
          const candidate = addMonthsISO(original, installment - 1)
          if (candidate <= closingDate) {
            date = candidate
            break
          }
        }
        if (!date) {
          skipped++
          continue
        }
        const type = signed < 0 ? 'income' : 'expense'
        const normalizedDesc = normalizeDescription(description)
        lines.push({
          date,
          statementDate: closingDate,
          type,
          amountCents: Math.abs(signed),
          description,
          cardPayment:
            type === 'income' &&
            (isCardPaymentDescription(description, true) ||
              (isMovimentacao && normalizedDesc.startsWith('PAGAMENTO')))
              ? true
              : undefined,
        })
      }
    }
  }

  if (lines.length === 0) {
    throw new Error(
      'Não reconheci lançamentos nesta fatura do cartão Ailos. Confira se é o PDF completo da fatura gerado pelo app da Ailos.',
    )
  }
  lines.sort(
    (a, b) => a.date.localeCompare(b.date) || a.description.localeCompare(b.description),
  )
  return {
    format: 'ailos-card-pdf',
    bankLabel: 'Fatura do cartão Ailos/Viacredi (PDF)',
    accountKind: 'credit_card',
    periodStart: lines[0].date,
    periodEnd: closingDate,
    initialBalanceCents:
      previousCents === undefined ? undefined : 0 - previousCents,
    finalBalanceCents: totalCents === undefined ? undefined : 0 - totalCents,
    lines,
    skippedLines: skipped,
  }
}

// ---------------------------------------------------------- classificação

export type LineClassification = 'new' | 'duplicate' | 'doubtful'

export interface ClassifiedLine {
  line: ParsedLine
  fingerprint: string
  classification: LineClassification
  /** Lançamento manual possivelmente equivalente (só duvidoso). */
  manualMatchId?: string
  /**
   * Lançamento já importado possivelmente equivalente (só duvidoso):
   * mesmo lançamento vindo de outro formato (CSV × OFX) com descrição
   * um pouco diferente, ou com o sinal trocado de uma importação antiga.
   * Mesclar mantém o existente (corrigindo o sinal, se for o caso).
   */
  existingMatchId?: string
  doubtfulReason?: 'manual' | 'sign-mismatch' | 'cross-format'
}

function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split('-').map(Number)
  const [by, bm, bd] = b.split('-').map(Number)
  const diff =
    new Date(ay, am - 1, ad).getTime() - new Date(by, bm - 1, bd).getTime()
  return Math.abs(Math.round(diff / 86_400_000))
}

/** Semelhança entre descrições normalizadas: 0..1 (Jaccard de palavras). */
export function descriptionSimilarity(a: string, b: string): number {
  const wordsA = new Set(normalizeDescription(a).split(' ').filter(Boolean))
  const wordsB = new Set(normalizeDescription(b).split(' ').filter(Boolean))
  if (wordsA.size === 0 || wordsB.size === 0) return 0
  const intersection = [...wordsA].filter((w) => wordsB.has(w)).length
  const union = new Set([...wordsA, ...wordsB]).size
  return intersection / union
}

/**
 * Descrições provavelmente do mesmo lançamento em formatos diferentes:
 * iguais após normalizar, uma contida na outra, palavras muito parecidas
 * ou mesmo prefixo de tipo ("DEBITO PIX", "CARTAO DEBITO", "CREDITO PIX")
 * — o restante (contraparte) pode vir diferente entre CSV e OFX.
 */
export function descriptionsLikelySame(a: string, b: string): boolean {
  const na = normalizeDescription(a)
  const nb = normalizeDescription(b)
  if (!na || !nb) return false
  if (na === nb) return true
  if (na.includes(nb) || nb.includes(na)) return true
  if (descriptionSimilarity(a, b) >= 0.6) return true
  const prefix = (text: string) => text.split(' ').slice(0, 2).join(' ')
  const genericPrefixes = [
    'DEBITO PIX',
    'CREDITO PIX',
    'CARTAO DEBITO',
    'CARTAO CREDITO',
  ]
  return prefix(na) === prefix(nb) && genericPrefixes.includes(prefix(na))
}

/**
 * Classifica cada linha do extrato contra o que já existe na conta:
 * - duplicate: identidade principal OU secundária (sem sinal/documento,
 *   cruzando CSV × PDF × OFX do mesmo banco) já existe em quantidade
 *   suficiente — contagem de ocorrências preserva idênticos legítimos;
 * - doubtful: lançamento manual/previsto equivalente, já importado com
 *   sinal trocado, ou já importado de outro formato com descrição um
 *   pouco diferente (mesma conta/valor/tipo, data do extrato igual ou a
 *   1 dia) — o usuário decide mesclar ou importar separado, nunca entra
 *   duplicado em silêncio;
 * - new: entra na confirmação.
 */
export function classifyLines(
  accountId: string,
  lines: ParsedLine[],
  existing: Transaction[],
  options?: { manualMatchWindowDays?: number },
): ClassifiedLine[] {
  const windowDays = options?.manualMatchWindowDays ?? 3
  // Lançamentos já importados nesta conta (transferência mesclada de
  // pagamento de fatura pode ter esta conta como destino).
  const importedPool = existing.filter(
    (tx) =>
      (tx.accountId === accountId || tx.destinationAccountId === accountId) &&
      tx.fingerprint,
  )
  const usedExisting = new Set<string>()
  const manualPool = existing.filter(
    (tx) =>
      tx.accountId === accountId &&
      !tx.fingerprint &&
      tx.type !== 'transfer' &&
      (tx.origin === 'manual' ||
        tx.origin === 'installment' ||
        tx.origin === 'recurring'),
  )
  const usedManual = new Set<string>()

  return lines.map((line) => {
    const fingerprint = lineFingerprint(accountId, line)
    const secondary = lineSecondaryFingerprint(accountId, line)
    const available = importedPool.filter((tx) => !usedExisting.has(tx.id))

    // 1) Identidade principal idêntica: já importado.
    const primary = available.find((tx) => tx.fingerprint === fingerprint)
    if (primary) {
      usedExisting.add(primary.id)
      return { line, fingerprint, classification: 'duplicate' as const }
    }
    // 2) Identidade secundária (outro formato, documento/FITID diferente):
    //    mesmo sinal = já importado; sinal trocado = duvidoso para
    //    corrigir o existente na mescla, sem duplicar.
    const secondaryMatches = available.filter(
      (tx) =>
        tx.accountId === accountId &&
        transactionSecondaryFingerprint(tx) === secondary,
    )
    const sameType = secondaryMatches.find((tx) => tx.type === line.type)
    if (sameType) {
      usedExisting.add(sameType.id)
      return { line, fingerprint, classification: 'duplicate' as const }
    }
    const oppositeType = secondaryMatches.find(
      (tx) => tx.type !== 'transfer' && tx.type !== line.type,
    )
    if (oppositeType) {
      usedExisting.add(oppositeType.id)
      return {
        line,
        fingerprint,
        classification: 'doubtful' as const,
        existingMatchId: oppositeType.id,
        doubtfulReason: 'sign-mismatch' as const,
      }
    }
    // 3) Outro formato com descrição/data levemente diferentes: mesmo
    //    valor e tipo, data do extrato igual ou a 1 dia e descrição
    //    provavelmente do mesmo lançamento -> duvidoso para ele decidir.
    const crossFormat = available
      .filter(
        (tx) =>
          tx.accountId === accountId &&
          tx.type === line.type &&
          tx.amountCents === line.amountCents &&
          daysBetween(tx.statementDate ?? tx.date, line.statementDate) <= 1 &&
          descriptionsLikelySame(
            tx.originalDescription ?? tx.description,
            line.description,
          ),
      )
      .sort(
        (a, b) =>
          descriptionSimilarity(
            b.originalDescription ?? b.description,
            line.description,
          ) -
          descriptionSimilarity(
            a.originalDescription ?? a.description,
            line.description,
          ),
      )[0]
    if (crossFormat) {
      usedExisting.add(crossFormat.id)
      return {
        line,
        fingerprint,
        classification: 'doubtful' as const,
        existingMatchId: crossFormat.id,
        doubtfulReason: 'cross-format' as const,
      }
    }
    // Pagamento de fatura já registrado como transferência manual.
    const transferPool = line.cardPayment
      ? existing.filter(
          (tx) =>
            tx.type === 'transfer' &&
            !tx.fingerprint &&
            (tx.accountId === accountId ||
              tx.destinationAccountId === accountId),
        )
      : []
    const manual =
      transferPool.find(
        (tx) =>
          !usedManual.has(tx.id) &&
          tx.amountCents === line.amountCents &&
          (daysBetween(tx.date, line.date) <= 3 ||
            daysBetween(tx.date, line.statementDate) <= 3),
      ) ??
      manualPool
        .filter(
          (tx) =>
            !usedManual.has(tx.id) &&
            tx.type === line.type &&
            tx.amountCents === line.amountCents &&
            (daysBetween(tx.date, line.date) <= windowDays ||
              daysBetween(tx.date, line.statementDate) <= windowDays),
        )
        .sort((a, b) => {
          const score = (tx: Transaction) => {
            const words = new Set(
              normalizeDescription(tx.description)
                .split(' ')
                .filter((w) => w.length > 2),
            )
            const lineWords = normalizeDescription(line.description).split(' ')
            return lineWords.filter((w) => words.has(w)).length
          }
          return (
            score(b) - score(a) ||
            daysBetween(a.date, line.date) - daysBetween(b.date, line.date)
          )
        })[0]
    if (manual) {
      usedManual.add(manual.id)
      return {
        line,
        fingerprint,
        classification: 'doubtful' as const,
        manualMatchId: manual.id,
        doubtfulReason: 'manual' as const,
      }
    }
    return { line, fingerprint, classification: 'new' as const }
  })
}

// ------------------------------------------------- limpeza de duplicados

export interface DuplicateGroup {
  /** Chave do grupo (conta|data do extrato|valor absoluto). */
  key: string
  date: string
  amountCents: number
  description: string
  /** Lançamento que fica (categorizado/editado e sinal plausível). */
  keeper: Transaction
  /** Cópias excedentes candidatas à remoção (manual nunca pré-marcado). */
  candidates: Transaction[]
}

/** Sinal plausível pela descrição ("DEBITO..." = saída, "CREDITO..." = entrada). */
function signPlausible(tx: Transaction): boolean {
  const normalized = normalizeDescription(
    tx.originalDescription ?? tx.description,
  )
  if (/^(DEBITO|CARTAO DEBITO)\b/.test(normalized)) return tx.type === 'expense'
  if (/^(CREDITO|CARTAO CREDITO)\b/.test(normalized)) {
    // No cartão, compra é despesa; na conta, crédito é entrada. Sem saber
    // o tipo da conta aqui, só o débito é inequívoco.
    return true
  }
  return true
}

function keeperScore(tx: Transaction): number {
  let score = 0
  if (signPlausible(tx)) score += 8
  if (tx.categoryId) score += 4
  if (tx.updatedAt !== tx.createdAt) score += 2
  if (!tx.needsReview) score += 1
  if (tx.origin === 'manual') score += 1
  return score
}

/**
 * Detecta duplicados prováveis já gravados numa conta: mesma data do
 * extrato, mesmo valor absoluto e descrição igual/parecida, vindos de
 * importação (ou manual equivalente). Agrupa para a limpeza com prévia:
 * um fica (o categorizado/editado, com sinal plausível) e os demais são
 * candidatos à remoção. Idênticos legítimos também aparecem aqui — por
 * isso nada é removido sem prévia e confirmação, e manual nunca vem
 * pré-marcado na tela.
 */
export function findDuplicateGroups(
  accountId: string,
  transactions: Transaction[],
): DuplicateGroup[] {
  const pool = transactions.filter(
    (tx) =>
      tx.accountId === accountId &&
      tx.type !== 'transfer' &&
      (tx.origin === 'imported' || tx.origin === 'manual') &&
      !tx.seriesId &&
      !tx.recurrenceId,
  )
  const byKey = new Map<string, Transaction[]>()
  for (const tx of pool) {
    const key = [accountId, tx.statementDate ?? tx.date, tx.amountCents].join(
      '|',
    )
    const group = byKey.get(key) ?? []
    group.push(tx)
    byKey.set(key, group)
  }
  const groups: DuplicateGroup[] = []
  for (const [key, txs] of byKey) {
    if (txs.length < 2) continue
    // Dentro de mesma data/valor, separa por descrição provavelmente igual.
    const clusters: Transaction[][] = []
    for (const tx of txs) {
      const cluster = clusters.find((items) =>
        items.some((item) =>
          descriptionsLikelySame(
            item.originalDescription ?? item.description,
            tx.originalDescription ?? tx.description,
          ),
        ),
      )
      if (cluster) cluster.push(tx)
      else clusters.push([tx])
    }
    for (const cluster of clusters) {
      if (cluster.length < 2) continue
      // Só é duplicado provável se ao menos um veio de importação.
      if (!cluster.some((tx) => tx.origin === 'imported')) continue
      const sorted = [...cluster].sort(
        (a, b) =>
          keeperScore(b) - keeperScore(a) ||
          a.createdAt.localeCompare(b.createdAt),
      )
      const [keeper, ...candidates] = sorted
      groups.push({
        key: `${key}|${normalizeDescription(keeper.originalDescription ?? keeper.description)}`,
        date: keeper.statementDate ?? keeper.date,
        amountCents: keeper.amountCents,
        description: keeper.originalDescription ?? keeper.description,
        keeper,
        candidates,
      })
    }
  }
  return groups.sort(
    (a, b) => b.date.localeCompare(a.date) || b.amountCents - a.amountCents,
  )
}

// --------------------------------------------------------- categorização

export interface CategoryRuleLike {
  /** Trecho normalizado da descrição. */
  pattern: string
  categoryId: string
  kind: 'income' | 'expense'
}

/** Regras iniciais genéricas (sem dados pessoais): padrão → nome da categoria pronta. */
export const SEED_RULES: ReadonlyArray<{
  pattern: string
  categoryName: string
  kind: 'income' | 'expense'
}> = [
  { pattern: 'SUPERMERCADO', categoryName: 'Alimentação (mercado)', kind: 'expense' },
  { pattern: 'ATACADISTA', categoryName: 'Alimentação (mercado)', kind: 'expense' },
  { pattern: 'MERCADO', categoryName: 'Alimentação (mercado)', kind: 'expense' },
  { pattern: 'POSTO', categoryName: 'Transporte e combustível', kind: 'expense' },
  { pattern: 'COMBUSTIVEL', categoryName: 'Transporte e combustível', kind: 'expense' },
  { pattern: 'FARMA', categoryName: 'Saúde', kind: 'expense' },
  { pattern: 'DROGARIA', categoryName: 'Saúde', kind: 'expense' },
  { pattern: 'RESTAURANTE', categoryName: 'Restaurantes e lanches', kind: 'expense' },
  { pattern: 'PIZZA', categoryName: 'Restaurantes e lanches', kind: 'expense' },
  { pattern: 'LANCHONETE', categoryName: 'Restaurantes e lanches', kind: 'expense' },
  { pattern: 'IOF', categoryName: 'Tarifas e juros bancários', kind: 'expense' },
  { pattern: 'JUROS', categoryName: 'Tarifas e juros bancários', kind: 'expense' },
  { pattern: 'TARIFA', categoryName: 'Tarifas e juros bancários', kind: 'expense' },
  { pattern: 'PREST EMPREST', categoryName: 'Empréstimos e financiamentos', kind: 'expense' },
  { pattern: 'EMPRESTIMO', categoryName: 'Empréstimos e financiamentos', kind: 'expense' },
  { pattern: 'PREVIDENCI', categoryName: 'Previdência e investimentos', kind: 'expense' },
  { pattern: 'SALARIO', categoryName: 'Salário', kind: 'income' },
  { pattern: 'DEVOLUCAO', categoryName: 'Reembolsos', kind: 'income' },
  { pattern: 'ESTORNO', categoryName: 'Reembolsos', kind: 'income' },
  { pattern: 'RENDIMENTO', categoryName: 'Rendimentos', kind: 'income' },
]

/** Pix genérico sem contraparte: não dá para categorizar sozinho. */
export function isGenericPix(description: string): boolean {
  const normalized = normalizeDescription(description)
  return (
    normalized.includes('PIX') &&
    (normalized.includes('PAGAMENTO EXTERNO PIX') ||
      normalized.includes('RECEBIMENTO EXTERNO PIX') ||
      normalized.includes('RECEBIMENTO AILOS PIX') ||
      normalized === 'DEBITO PIX' ||
      normalized === 'CREDITO PIX' ||
      // Nubank sem contraparte: só o tipo, nada depois do "Pix".
      /^TRANSFERENCIA (ENVIADA|RECEBIDA) PELO PIX( VIA OPEN BANKING)?$/.test(
        normalized,
      ))
  )
}

/**
 * Sugere categoria: regras aprendidas do perfil primeiro, depois as
 * genéricas resolvidas pelo nome. Retorna undefined = fica a revisar.
 */
export function suggestCategoryId(
  line: ParsedLine,
  learnedRules: CategoryRuleLike[],
  categories: Array<{ id: string; name: string; kind: string; archived: boolean }>,
): string | undefined {
  if (line.cardPayment) return undefined // pagamento de fatura não tem categoria
  const normalized = normalizeDescription(line.description)
  for (const rule of learnedRules) {
    if (rule.kind === line.type && normalized.includes(rule.pattern)) {
      const category = categories.find(
        (item) => item.id === rule.categoryId && !item.archived,
      )
      if (category) return category.id
    }
  }
  if (isGenericPix(line.description)) return undefined
  for (const seed of SEED_RULES) {
    if (seed.kind === line.type && normalized.includes(seed.pattern)) {
      const category = categories.find(
        (item) =>
          !item.archived &&
          item.kind === seed.kind &&
          item.name === seed.categoryName,
      )
      if (category) return category.id
    }
  }
  return undefined
}

/** Trecho sugerido para virar regra aprendida a partir da descrição. */
export function rulePatternFromDescription(description: string): string {
  // Formato "Tipo - Contraparte/Estabelecimento - ...": a regra útil é a
  // contraparte (Nubank: Pix e compra no débito vêm assim).
  const segments = description.split(' - ').map((part) => part.trim())
  if (segments.length >= 2 && segments[1]) {
    const counterparty = normalizeDescription(segments[1])
    if (
      counterparty &&
      !isGenericPix(description) &&
      !/^(PAGAMENTO|RECEBIMENTO) (EXTERNO|AILOS) PIX$/.test(counterparty)
    ) {
      return counterparty.slice(0, 40).trim()
    }
    // Pix genérico: cai no padrão completo abaixo, para categorizar os
    // iguais da fila de uma vez (comportamento da Etapa 4).
  }
  const normalized = normalizeDescription(description)
  const withoutPrefix = normalized
    .replace(/^CARTAO (DEBITO|CREDITO) /, '')
    .replace(/^(DEBITO|CREDITO) PIX /, '')
    // Parcela da fatura ("LOJA EXEMPLO 02 03" após normalizar): a regra é
    // da loja, para valer também nas parcelas dos meses seguintes.
    .replace(/\s+\d{1,2} \d{1,2}$/, '')
    .trim()
  return withoutPrefix.slice(0, 40).trim()
}

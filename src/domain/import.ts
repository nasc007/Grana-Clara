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

export type StatementFormat = 'ailos-csv' | 'ailos-pdf' | 'ofx'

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
  const blocks = text.split(/<(?:CC)?STMTTRN>/i).slice(1)
  for (const rawBlock of blocks) {
    const block = rawBlock.split(/<\/(?:CC)?STMTTRN>|<(?:CC)?STMTTRN>/i)[0]
    const amount = parseMoneyToCents(ofxTagValue(block, 'TRNAMT') ?? '')
    const date = ofxDateToISO(ofxTagValue(block, 'DTPOSTED'))
    if (amount === null || amount === 0 || !date) {
      skipped++
      continue
    }
    const memo = ofxTagValue(block, 'MEMO')
    const name = ofxTagValue(block, 'NAME')
    const description =
      memo && name && !memo.toUpperCase().includes(name.toUpperCase())
        ? `${memo} - ${name}`
        : (memo ?? name ?? 'Lançamento do extrato')
    const fitid = ofxTagValue(block, 'FITID')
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
      type = amount > 0 ? 'income' : 'expense'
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
  const ledgerBalance =
    parseMoneyToCents(ofxTagValue(ledgerBlock, 'BALAMT') ?? '') ?? undefined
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
    periodStart: ofxDateToISO(ofxTagValue(text, 'DTSTART')) ?? dates[0],
    periodEnd: ofxDateToISO(ofxTagValue(text, 'DTEND')) ?? dates[dates.length - 1],
    finalBalanceCents,
    lines,
    skippedLines: skipped,
  }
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

/**
 * Extrai linhas de texto de um PDF simples (streams FlateDecode com células
 * posicionadas por Td e mostradas com Tj), agrupando células da mesma
 * altura. Sem biblioteca externa: usa DecompressionStream do navegador.
 * Retorna null quando o PDF não segue esse padrão.
 */
export async function extractPdfTextRows(
  buffer: ArrayBuffer,
): Promise<string[] | null> {
  const bytes = new Uint8Array(buffer)
  const latin1 = new TextDecoder('iso-8859-1').decode(bytes)
  if (!latin1.startsWith('%PDF')) return null
  const rows: string[] = []
  const streamPattern = /(?<!end)stream\r?\n/g
  let match: RegExpExecArray | null
  let foundText = false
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
    if (!content.includes(' Tj')) continue
    foundText = true
    const cells: Array<{ x: number; y: number; text: string }> = []
    const cellPattern =
      /(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+Td\s*\(((?:\\.|[^\\()])*)\)\s*Tj/g
    let cell: RegExpExecArray | null
    while ((cell = cellPattern.exec(content)) !== null) {
      const text = cell[3]
        .replace(/\\([()\\])/g, '$1')
        .replace(/\\n/g, ' ')
        .trim()
      if (text) cells.push({ x: Number(cell[1]), y: Number(cell[2]), text })
    }
    // Agrupa por altura (mesma linha da tabela), ordena por x.
    const byY = new Map<number, typeof cells>()
    for (const item of cells) {
      const key = Math.round(item.y * 2) / 2
      const group = byY.get(key) ?? []
      group.push(item)
      byY.set(key, group)
    }
    const sortedY = [...byY.keys()].sort((a, b) => b - a)
    for (const y of sortedY) {
      const group = (byY.get(y) ?? []).sort((a, b) => a.x - b.x)
      rows.push(group.map((item) => item.text).join(' '))
    }
  }
  return foundText ? rows : null
}

// ---------------------------------------------------------- classificação

export type LineClassification = 'new' | 'duplicate' | 'doubtful'

export interface ClassifiedLine {
  line: ParsedLine
  fingerprint: string
  classification: LineClassification
  /** Lançamento manual possivelmente equivalente (só duvidoso). */
  manualMatchId?: string
}

function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split('-').map(Number)
  const [by, bm, bd] = b.split('-').map(Number)
  const diff =
    new Date(ay, am - 1, ad).getTime() - new Date(by, bm - 1, bd).getTime()
  return Math.abs(Math.round(diff / 86_400_000))
}

/**
 * Classifica cada linha do extrato contra o que já existe na conta:
 * - duplicate: impressão digital já existe em quantidade suficiente;
 * - doubtful: há lançamento manual ou previsto (parcela/recorrência
 *   pendente) equivalente (mesma conta/valor/tipo, data próxima) — o
 *   usuário decide mesclar ou importar separado;
 * - new: entra na confirmação.
 */
export function classifyLines(
  accountId: string,
  lines: ParsedLine[],
  existing: Transaction[],
  options?: { manualMatchWindowDays?: number },
): ClassifiedLine[] {
  // Conta corrente: manual equivalente fica a poucos dias do extrato.
  // Cartão: a fatura só exporta depois de fechar, e a compra lançada à mão
  // durante o mês pode estar com data bem diferente da do arquivo — janela
  // maior só gera a pergunta "é o mesmo?", nunca mescla sozinho.
  const windowDays = options?.manualMatchWindowDays ?? 3
  const existingCount = new Map<string, number>()
  for (const tx of existing) {
    // Transferência mesclada (pagamento de fatura) pode ter a conta de
    // destino como a conta do extrato.
    if (
      (tx.accountId !== accountId && tx.destinationAccountId !== accountId) ||
      !tx.fingerprint
    )
      continue
    existingCount.set(tx.fingerprint, (existingCount.get(tx.fingerprint) ?? 0) + 1)
  }
  const manualPool = existing.filter(
    (tx) =>
      tx.accountId === accountId &&
      !tx.fingerprint &&
      tx.type !== 'transfer' &&
      // Manual ou previsto da Etapa 5 (parcela/recorrência): se o extrato
      // traz o mesmo dinheiro, é duvidoso para mesclar sem duplicar.
      (tx.origin === 'manual' ||
        tx.origin === 'installment' ||
        tx.origin === 'recurring'),
  )
  const usedManual = new Set<string>()
  const seenInFile = new Map<string, number>()

  return lines.map((line) => {
    const fingerprint = lineFingerprint(accountId, line)
    const occurrence = (seenInFile.get(fingerprint) ?? 0) + 1
    seenInFile.set(fingerprint, occurrence)
    if (occurrence <= (existingCount.get(fingerprint) ?? 0)) {
      return { line, fingerprint, classification: 'duplicate' as const }
    }
    // Pagamento de fatura: se o usuário já registrou como transferência
    // manual (conta corrente -> cartão), é duvidoso para mesclar e não
    // baixar a fatura duas vezes.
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
          // Melhor candidato primeiro: descrição parecida, depois data perto.
          const score = (tx: Transaction) => {
            const words = new Set(
              normalizeDescription(tx.description).split(' ').filter((w) => w.length > 2),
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
      }
    }
    return { line, fingerprint, classification: 'new' as const }
  })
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
    .trim()
  return withoutPrefix.slice(0, 40).trim()
}

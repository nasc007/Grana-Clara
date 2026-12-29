import { useLayoutEffect, useRef } from 'react'
import { formatBRL } from './domain/profile'
import { centsToInput, parseMoneyToCents } from './domain/finance'

/** Teto de dígitos da máscara: até 999.999.999.999,99 sem perder precisão. */
const MAX_MONEY_DIGITS = 14

/**
 * Máscara monetária pt-BR no padrão de app de banco: só os dígitos
 * digitados contam, sempre como centavos. Digitar 123456 mostra
 * "1.234,56"; digitar 5 mostra "0,05". Apagar remove o último dígito
 * e o valor "anda" para a direita (1.234,56 → 123,45 → … → 0,00).
 * Campo sem nenhum dígito fica vazio (placeholder "0,00").
 * Com `allowNegative`, um "-" no texto mantém o sinal (saldo inicial,
 * alternado pelo botão ± porque o teclado decimal não tem menos).
 */
export function maskMoneyValue(raw: string, allowNegative = false): string {
  const negative = allowNegative && raw.includes('-')
  const digits = raw
    .replace(/\D/g, '')
    .replace(/^0+(?=\d)/, '')
    .slice(0, MAX_MONEY_DIGITS)
  if (!digits) return ''
  const cents = Number(digits)
  return centsToInput(negative ? -cents : cents)
}

/**
 * Colar é diferente de digitar: quem cola "50", "1234.56" ou
 * "R$ 1.234,56" quer aquele valor em reais, não 0,50. Por isso o
 * texto colado passa pelo parser normal e só então ganha a máscara.
 * Retorna null quando o texto colado não é um valor reconhecível.
 */
export function pastedMoneyValue(
  text: string,
  allowNegative = false,
): string | null {
  const cents = parseMoneyToCents(text)
  if (cents === null) return null
  const signed = allowNegative ? cents : Math.abs(cents)
  // Limita ao mesmo teto da digitação para o campo não estourar.
  if (String(Math.abs(signed)).length > MAX_MONEY_DIGITS) return null
  return centsToInput(signed)
}

/**
 * Campo de valor com máscara monetária enquanto digita (pontos de
 * milhar e vírgula de centavos automáticos). O estado continua sendo
 * o texto formatado "1.234,56", que `parseMoneyToCents` já entende —
 * por dentro, dinheiro segue em centavos. Cursor sempre no fim,
 * como nos apps de banco.
 */
export function MoneyInput({
  value,
  onChange,
  className = 'gc-input',
  style,
  placeholder = '0,00',
  ariaLabel,
  autoFocus = false,
  allowNegative = false,
}: {
  value: string
  onChange: (maskedValue: string) => void
  className?: string
  style?: React.CSSProperties
  placeholder?: string
  ariaLabel: string
  autoFocus?: boolean
  /** Só o saldo inicial pode ser negativo (botão ± ao lado). */
  allowNegative?: boolean
}) {
  const inputRef = useRef<HTMLInputElement>(null)

  // A máscara pode inserir um ponto de milhar antes do cursor; sem
  // isto ele ficaria no meio do valor e o próximo dígito entraria
  // no lugar errado. Padrão de máscara: cursor estável no fim.
  useLayoutEffect(() => {
    const input = inputRef.current
    if (input && document.activeElement === input) {
      const end = input.value.length
      input.setSelectionRange(end, end)
    }
  }, [value])

  return (
    <input
      ref={inputRef}
      className={className}
      style={style}
      value={value}
      onChange={(event) =>
        onChange(maskMoneyValue(event.target.value, allowNegative))
      }
      onPaste={(event) => {
        const pasted = pastedMoneyValue(
          event.clipboardData.getData('text'),
          allowNegative,
        )
        if (pasted !== null) {
          event.preventDefault()
          onChange(pasted)
        }
      }}
      inputMode="decimal"
      autoComplete="off"
      placeholder={placeholder}
      autoFocus={autoFocus}
      aria-label={ariaLabel}
    />
  )
}

/**
 * Totais Entradas / Saídas / Resultado sem sobreposição no celular.
 *
 * Três colunas não cabem valores de 5 dígitos com centavos
 * ("R$ 12.103,25") em telas de ~360–390px: as colunas ficam com
 * ~80px e os valores grudam. Por isso Entradas e Saídas dividem a
 * primeira linha (metade da largura cada) e o Resultado ocupa a
 * linha inteira abaixo, com fonte que encolhe conforme a tela.
 */
export function MoneyTotals({
  incomeCents,
  expenseCents,
  resultCents,
  resultLabel = 'Resultado do mês',
  onDark = false,
}: {
  incomeCents: number
  expenseCents: number
  resultCents: number
  /**
   * "Resultado do mês" deixa claro que é entradas − saídas do período,
   * não o saldo das contas. Relatórios de outro período usam
   * "Resultado do período".
   */
  resultLabel?: string
  /** true quando o cartão tem fundo escuro/colorido (dashboard). */
  onDark?: boolean
}) {
  const labelClass = onDark
    ? 'text-white/70'
    : ''
  const labelStyle = onDark ? undefined : { color: 'var(--gc-muted)' }
  const incomeClass = onDark
    ? 'text-[#a3e635]'
    : 'text-[#65a30d] dark:text-[#a3e635]'
  const expenseClass = onDark
    ? 'text-[#fda4af]'
    : 'text-[#e11d48] dark:text-[#fb7185]'
  const resultClass = onDark
    ? ''
    : resultCents > 0
      ? 'text-[#65a30d] dark:text-[#a3e635]'
      : resultCents < 0
        ? 'text-[#e11d48] dark:text-[#fb7185]'
        : ''

  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-2">
      <div className="min-w-0 text-center">
        <p
          className={`text-[11px] font-bold tracking-wide uppercase ${labelClass}`}
          style={labelStyle}
        >
          Entradas
        </p>
        <p
          className={`font-black whitespace-nowrap tabular-nums ${incomeClass}`}
          style={{ fontSize: 'clamp(0.8125rem, 4.2vw, 1rem)' }}
        >
          {formatBRL(incomeCents)}
        </p>
      </div>
      <div className="min-w-0 text-center">
        <p
          className={`text-[11px] font-bold tracking-wide uppercase ${labelClass}`}
          style={labelStyle}
        >
          Saídas
        </p>
        <p
          className={`font-black whitespace-nowrap tabular-nums ${expenseClass}`}
          style={{ fontSize: 'clamp(0.8125rem, 4.2vw, 1rem)' }}
        >
          {formatBRL(expenseCents)}
        </p>
      </div>
      <div
        className="col-span-2 flex items-baseline justify-between gap-3 border-t pt-2"
        style={{
          borderColor: onDark ? 'rgb(255 255 255 / 0.2)' : 'var(--gc-border)',
        }}
      >
        <p
          className={`text-[11px] font-bold tracking-wide uppercase ${labelClass}`}
          style={labelStyle}
        >
          {resultLabel}
        </p>
        <p
          className={`font-black whitespace-nowrap tabular-nums ${resultClass}`}
          style={{ fontSize: 'clamp(0.9375rem, 4.8vw, 1.125rem)' }}
        >
          {formatBRL(resultCents)}
        </p>
      </div>
    </div>
  )
}

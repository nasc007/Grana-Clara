import { formatBRL } from './domain/profile'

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
  onDark = false,
}: {
  incomeCents: number
  expenseCents: number
  resultCents: number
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
          Resultado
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

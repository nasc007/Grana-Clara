import { describe, expect, it } from 'vitest'
import {
  addMonthsISO,
  goalProgress,
  occurrenceDates,
  splitInstallments,
  stripInstallmentSuffix,
} from './planning'

describe('parcelas (domínio)', () => {
  it('divide fechando o total, centavos de resto na última', () => {
    expect(splitInstallments(10_000, 3)).toEqual([3333, 3333, 3334])
    expect(splitInstallments(99_999, 10).reduce((a, b) => a + b, 0)).toBe(99_999)
    expect(splitInstallments(120_000, 12)).toEqual(Array(12).fill(10_000))
  })

  it('soma meses mantendo o dia âncora com clamp', () => {
    expect(addMonthsISO('2027-01-31', 1)).toBe('2027-02-28')
    expect(addMonthsISO('2027-01-31', 2)).toBe('2027-03-31')
    expect(addMonthsISO('2026-12-15', 1)).toBe('2027-01-15')
  })

  it('remove sufixo de parcela da descrição', () => {
    expect(stripInstallmentSuffix('TV (3/10)')).toBe('TV')
    expect(stripInstallmentSuffix('TV')).toBe('TV')
  })
})

describe('recorrência (domínio)', () => {
  it('gera ocorrências mensais respeitando início, fim e generatedThrough', () => {
    const base = {
      startDate: '2027-01-10',
      frequency: 'monthly' as const,
      endDate: '2027-04-10',
    }
    expect(occurrenceDates(base, '2028-01-10')).toEqual([
      '2027-01-10',
      '2027-02-10',
      '2027-03-10',
      '2027-04-10',
    ])
    expect(
      occurrenceDates({ ...base, generatedThrough: '2027-02-10' }, '2028-01-10'),
    ).toEqual(['2027-03-10', '2027-04-10'])
  })

  it('semanal e anual', () => {
    expect(
      occurrenceDates(
        { startDate: '2027-01-04', frequency: 'weekly' },
        '2027-01-25',
      ),
    ).toEqual(['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25'])
    expect(
      occurrenceDates(
        { startDate: '2024-02-29', frequency: 'yearly' },
        '2027-03-01',
      ),
    ).toEqual(['2024-02-29', '2025-02-28', '2026-02-28', '2027-02-28'])
  })
})

describe('meta (domínio)', () => {
  it('progresso, falta e ritmo mensal até o prazo', () => {
    const progress = goalProgress(
      { targetCents: 600_000, deadline: '2027-06-29' },
      [
        {
          id: 'a',
          profileId: 'p',
          goalId: 'g',
          amountCents: 150_000,
          date: '2026-12-29',
          createdAt: '',
        },
      ],
      '2026-12-29',
    )
    expect(progress.savedCents).toBe(150_000)
    expect(progress.remainingCents).toBe(450_000)
    expect(progress.percent).toBe(25)
    expect(progress.monthsLeft).toBe(6)
    expect(progress.monthlyPaceCents).toBe(75_000)
    expect(progress.reached).toBe(false)
  })

  it('sem prazo não inventa ritmo; alcançada limita a 100%', () => {
    const noDeadline = goalProgress({ targetCents: 10_000 }, [], '2026-12-29')
    expect(noDeadline.monthlyPaceCents).toBeNull()
    const reached = goalProgress(
      { targetCents: 10_000, deadline: '2027-01-01' },
      [
        {
          id: 'a',
          profileId: 'p',
          goalId: 'g',
          amountCents: 12_000,
          date: '2026-12-29',
          createdAt: '',
        },
      ],
      '2026-12-29',
    )
    expect(reached.percent).toBe(100)
    expect(reached.reached).toBe(true)
    expect(reached.monthlyPaceCents).toBeNull()
  })
})

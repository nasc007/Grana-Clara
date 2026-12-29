import { describe, expect, it } from 'vitest'
import { formatBRL, initialsOf } from './profile'
import { resolveTheme } from '../theme'

describe('domínio', () => {
  it('gera iniciais do avatar', () => {
    expect(initialsOf('Maria Clara Souza')).toBe('MS')
    expect(initialsOf('João')).toBe('J')
    expect(initialsOf('')).toBe('?')
  })

  it('formata centavos em Real', () => {
    expect(formatBRL(123456)).toContain('1.234,56')
    expect(formatBRL(0)).toContain('0,00')
  })

  it('resolve tema automático pelo aparelho', () => {
    expect(resolveTheme('auto', true)).toBe('dark')
    expect(resolveTheme('auto', false)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
    expect(resolveTheme('light', true)).toBe('light')
  })
})

import type { ThemePreference } from './domain/profile'

const THEME_KEY = 'grana-clara:theme'

export function resolveTheme(
  preference: ThemePreference,
  systemDark: boolean,
): 'light' | 'dark' {
  if (preference === 'auto') return systemDark ? 'dark' : 'light'
  return preference
}

export function applyTheme(preference: ThemePreference): void {
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  const resolved = resolveTheme(preference, systemDark)
  document.documentElement.dataset.theme = resolved
  document.documentElement.style.colorScheme = resolved
  document.documentElement.style.backgroundColor =
    resolved === 'dark' ? '#0b1020' : '#f7f8fc'
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', resolved === 'dark' ? '#0b1020' : '#f7f8fc')
  try {
    window.localStorage.setItem(THEME_KEY, preference)
  } catch {
    // Preferência vale só na sessão se não houver armazenamento.
  }
}

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildServiceWorker } from './sw-template'
import {
  detectInstallPlatform,
  dismissWelcome,
  isWelcomeDismissed,
  shouldShowWelcome,
} from './welcome'

describe('service worker (app shell offline)', () => {
  const sw = buildServiceWorker(
    ['./', 'index.html', 'assets/index-abc.js', 'manifest.webmanifest', 'icons/icon-192.png'],
    'abc123',
  )

  it('precacheia só o app shell, com cache versionado', () => {
    expect(sw).toContain("const CACHE_NAME = 'grana-clara-abc123'")
    expect(sw).toContain('index.html')
    expect(sw).toContain('assets/index-abc.js')
    expect(sw).toContain('icons/icon-192.png')
    expect(sw).toContain('cache.addAll(PRECACHE_URLS)')
  })

  it('atualização só com SKIP_WAITING e navegação com fallback offline', () => {
    expect(sw).toContain("event.data.type === 'SKIP_WAITING'")
    expect(sw).toContain("request.mode === 'navigate'")
    expect(sw).toContain("caches.match('index.html')")
    // Só GET da mesma origem: nada de dados financeiros no cache.
    expect(sw).toContain("request.method !== 'GET'")
    expect(sw).toContain('url.origin !== self.location.origin')
  })
})

describe('manifest do PWA', () => {
  it('nome, cores da identidade e ícones instaláveis', () => {
    const manifest = JSON.parse(
      readFileSync(join(process.cwd(), 'public/manifest.webmanifest'), 'utf8'),
    )
    expect(manifest.name).toContain('Grana Clara')
    expect(manifest.short_name).toBe('Grana Clara')
    expect(manifest.display).toBe('standalone')
    expect(manifest.theme_color).toBe('#0B1020')
    expect(manifest.background_color).toBe('#0B1020')
    expect(manifest.lang).toBe('pt-BR')
    const sizes = manifest.icons.map((icon: { sizes: string }) => icon.sizes)
    expect(sizes).toContain('192x192')
    expect(sizes).toContain('512x512')
    expect(
      manifest.icons.some(
        (icon: { purpose: string }) => icon.purpose === 'maskable',
      ),
    ).toBe(true)
  })
})

describe('aviso de primeiro uso / instalação', () => {
  it('mostra uma vez no navegador, nunca instalado nem após dispensar', () => {
    expect(shouldShowWelcome({ installed: false, dismissed: false })).toBe(true)
    expect(shouldShowWelcome({ installed: true, dismissed: false })).toBe(false)
    expect(shouldShowWelcome({ installed: false, dismissed: true })).toBe(false)
  })

  it('dispensar fica salvo neste navegador', () => {
    const store = new Map<string, string>()
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    }
    expect(isWelcomeDismissed(storage)).toBe(false)
    dismissWelcome(storage)
    expect(isWelcomeDismissed(storage)).toBe(true)
  })

  it('detecta a plataforma para os passos de instalação', () => {
    expect(detectInstallPlatform('Mozilla/5.0 (Linux; Android 15)')).toBe('android')
    expect(detectInstallPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)')).toBe('ios')
    expect(detectInstallPlatform('Mozilla/5.0 (Windows NT 10.0)')).toBe('desktop')
    expect(detectInstallPlatform('Mozilla/5.0 (Macintosh)', 5)).toBe('ios')
  })
})

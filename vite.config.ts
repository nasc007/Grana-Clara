import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { buildServiceWorker } from './src/pwa/sw-template'
import { PWA_ICONS, renderIconPng } from './scripts/icon-render.mjs'

/** Arquivos de public/ que entram no precache (app shell). */
const PUBLIC_PRECACHE = [
  'manifest.webmanifest',
  'favicon.svg',
  ...PWA_ICONS.map((icon) => `icons/${icon.file}`),
]

/**
 * Gera no build:
 * - dist/icons/*.png — ícones do PWA desenhados por código
 *   (scripts/icon-render.mjs), sem binário versionado e sem passo
 *   manual no workflow de publicação;
 * - dist/sw.js — service worker com a lista real de arquivos do build
 *   (JS/CSS com hash) e versão de cache derivada do conteúdo: qualquer
 *   mudança no app gera cache novo e dispara o aviso de atualização.
 *   Só o app shell entra no cache; dados financeiros ficam no IndexedDB.
 */
function pwaPlugin(): Plugin {
  return {
    name: 'grana-clara-pwa',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const icon of PWA_ICONS) {
        this.emitFile({
          type: 'asset',
          fileName: `icons/${icon.file}`,
          source: renderIconPng(icon.size, icon),
        })
      }
      const bundleFiles = Object.values(bundle)
        .map((item) => item.fileName)
        .filter((fileName) => /\.(?:html|js|css)$/.test(fileName))
        .sort()
      const precacheUrls = ['./', 'index.html', ...bundleFiles, ...PUBLIC_PRECACHE]
      // Versão do cache derivada do conteúdo do build (hash simples,
      // sem dependência): qualquer mudança gera cache novo.
      let hash = 0x811c9dc5
      const mix = (text: string) => {
        for (let i = 0; i < text.length; i += 1) {
          hash ^= text.charCodeAt(i)
          hash = Math.imul(hash, 0x01000193)
        }
      }
      for (const item of Object.values(bundle)) {
        mix(item.fileName)
        mix(item.type === 'chunk' ? item.code : String(item.source))
      }
      const version = (hash >>> 0).toString(16).padStart(8, '0')
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: buildServiceWorker(precacheUrls, version),
      })
    },
  }
}

export default defineConfig({
  // Publicado no GitHub Pages em https://nasc007.github.io/Grana-Clara/
  base: '/Grana-Clara/',
  plugins: [react(), tailwindcss(), pwaPlugin()],
})

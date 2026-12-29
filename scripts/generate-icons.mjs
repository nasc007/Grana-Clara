/**
 * Grava os ícones PNG do PWA em public/icons/ (desenvolvimento).
 * Na publicação eles são gerados no próprio build (vite.config.ts),
 * sem binário versionado. Uso: npm run icons
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PWA_ICONS, renderIconPng } from './icon-render.mjs'

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons')

mkdirSync(OUT_DIR, { recursive: true })
for (const icon of PWA_ICONS) {
  const png = renderIconPng(icon.size, icon)
  writeFileSync(join(OUT_DIR, icon.file), png)
  console.log(`${icon.file}: ${icon.size}x${icon.size}, ${png.length} bytes`)
}

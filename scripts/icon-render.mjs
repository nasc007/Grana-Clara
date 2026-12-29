/**
 * Desenho e renderização dos ícones PNG do PWA, a partir do mesmo desenho
 * do favicon.svg: círculo verde-lima com cifrão violeta sobre azul-noite
 * #0B1020.
 *
 * Sem dependências: escreve PNG com zlib do próprio Node e desenha por
 * distância a segmentos/círculo (supersampling 2x para suavizar bordas).
 *
 * Usado em dois lugares:
 * - no build (vite.config.ts emite dist/icons/*.png), para os ícones
 *   existirem na publicação sem binário versionado e sem passo manual
 *   no workflow;
 * - `npm run icons` (scripts/generate-icons.mjs), que grava em
 *   public/icons/ para desenvolvimento.
 */
import { deflateSync } from 'node:zlib'

const NIGHT = [0x0b, 0x10, 0x20, 255]
const LIME = [0xa3, 0xe6, 0x35, 255]
const VIOLET = [0x8b, 0x5c, 0xf6, 255]
const TRANSPARENT = [0, 0, 0, 0]

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1
  const dy = y2 - y1
  const lengthSq = dx * dx + dy * dy
  const t =
    lengthSq === 0
      ? 0
      : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lengthSq))
  const cx = x1 + t * dx
  const cy = y1 + t * dy
  return Math.hypot(px - cx, py - cy)
}

function insideRoundedRect(x, y, size, radius) {
  const cx = Math.max(radius, Math.min(size - radius, x))
  const cy = Math.max(radius, Math.min(size - radius, y))
  return Math.hypot(x - cx, y - cy) <= radius
}

// Cifrão do favicon: haste vertical + curva em S (polilinha aproximada).
const DOLLAR_SEGMENTS = [
  [32, 20, 32, 44],
  [38.5, 25.5, 33, 22.5],
  [33, 22.5, 26.5, 24.5],
  [26.5, 24.5, 25.5, 29],
  [25.5, 29, 30, 31.5],
  [30, 31.5, 36.5, 33.5],
  [36.5, 33.5, 38.5, 37],
  [38.5, 37, 35, 41],
  [35, 41, 27, 40.5],
  [27, 40.5, 25, 38],
]

/**
 * Cor de um pixel em coordenadas do viewBox 64x64 do favicon.
 * `bleed`: fundo ocupa todo o quadrado (maskable/apple); senão, cantos
 * arredondados com transparência. `glyphScale`: encolhe o desenho para a
 * zona segura do ícone maskable.
 */
function pixelAt(u, v, { bleed, glyphScale }) {
  if (!bleed && !insideRoundedRect(u, v, 64, 14)) return TRANSPARENT
  const x = 32 + (u - 32) / glyphScale
  const y = 32 + (v - 32) / glyphScale
  // Círculo verde-lima: centro 32,32, raio 17, traço 5 (favicon).
  if (Math.abs(Math.hypot(x - 32, y - 32) - 17) <= 2.5) return LIME
  // Cifrão violeta, traço 4 (favicon).
  for (const [x1, y1, x2, y2] of DOLLAR_SEGMENTS) {
    if (distToSegment(x, y, x1, y1, x2, y2) <= 2) return VIOLET
  }
  return NIGHT
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c
  }
  return table
})()

function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

export function renderIconPng(size, options) {
  const supersample = 2
  const raw = Buffer.alloc(size * (1 + size * 4))
  for (let row = 0; row < size; row += 1) {
    const rowStart = row * (1 + size * 4)
    raw[rowStart] = 0 // filtro: nenhum
    for (let col = 0; col < size; col += 1) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let sy = 0; sy < supersample; sy += 1) {
        for (let sx = 0; sx < supersample; sx += 1) {
          const u = ((col + (sx + 0.5) / supersample) / size) * 64
          const v = ((row + (sy + 0.5) / supersample) / size) * 64
          const [pr, pg, pb, pa] = pixelAt(u, v, options)
          // Pré-multiplica para a média não escurecer bordas transparentes.
          r += (pr * pa) / 255
          g += (pg * pa) / 255
          b += (pb * pa) / 255
          a += pa
        }
      }
      const samples = supersample * supersample
      const alpha = a / samples
      const offset = rowStart + 1 + col * 4
      raw[offset] = alpha === 0 ? 0 : Math.round(r / samples / (alpha / 255))
      raw[offset + 1] = alpha === 0 ? 0 : Math.round(g / samples / (alpha / 255))
      raw[offset + 2] = alpha === 0 ? 0 : Math.round(b / samples / (alpha / 255))
      raw[offset + 3] = Math.round(alpha)
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bits por canal
  ihdr[9] = 6 // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

export const PWA_ICONS = [
  { file: 'icon-192.png', size: 192, bleed: false, glyphScale: 1 },
  { file: 'icon-512.png', size: 512, bleed: false, glyphScale: 1 },
  { file: 'icon-maskable-512.png', size: 512, bleed: true, glyphScale: 0.72 },
  { file: 'apple-touch-icon.png', size: 180, bleed: true, glyphScale: 0.88 },
]

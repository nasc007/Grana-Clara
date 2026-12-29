export interface PwaIcon {
  file: string
  size: number
  bleed: boolean
  glyphScale: number
}

export declare const PWA_ICONS: PwaIcon[]

export declare function renderIconPng(
  size: number,
  options: { bleed: boolean; glyphScale: number },
): Buffer

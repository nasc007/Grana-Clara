/**
 * Declarações mínimas de Node usadas só pelos testes de PWA
 * (leitura do manifest), sem adicionar @types/node ao projeto.
 */
declare module 'node:fs' {
  export function readFileSync(path: string, encoding: 'utf8'): string
}

declare module 'node:path' {
  export function join(...parts: string[]): string
}

declare const process: { cwd(): string }

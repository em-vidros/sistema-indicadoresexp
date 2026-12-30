import { createHash } from 'node:crypto'

/** Muda a cada publicacao, porque o mesmo dado pode sair em outro formato com codigo novo. */
export const PUBLICACAO = process.env['VERCEL_DEPLOYMENT_ID'] ?? Date.now().toString(36)

export function etiquetaDe(...partes: readonly unknown[]): string {
  return `"${createHash('sha256').update(JSON.stringify([PUBLICACAO, ...partes])).digest('base64url')}"`
}

/**
 * O `if-none-match` pode trazer varias etiquetas, e quem comprime a resposta no caminho a
 * devolve enfraquecida, com `W/` na frente. Para uma leitura as duas formas valem o mesmo.
 */
export function confereEtiqueta(cabecalho: string | null | undefined, etiqueta: string): boolean {
  return (cabecalho ?? '').split(',').some((item) => item.trim().replace(/^W\//, '') === etiqueta)
}

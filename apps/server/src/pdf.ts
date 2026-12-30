export const LIMITE_PDF = 4 * 1024 * 1024

/** `%PDF-`. E o que faz de um arquivo um PDF; o `type` do multipart e so o que o cliente disse. */
const ASSINATURA = [0x25, 0x50, 0x44, 0x46, 0x2d]

export const ehPdf = (conteudo: Uint8Array): boolean =>
  ASSINATURA.every((byte, indice) => conteudo[indice] === byte)

export const sha256Hex = (conteudo: Uint8Array): string => new Bun.CryptoHasher('sha256').update(conteudo).digest('hex')

/**
 * O tipo e literal, e nao o `mime` da linha do banco: aquele valor veio do que o cliente
 * declarou no multipart, e ecoa-lo e o que transforma upload em XSS.
 */
export function responderPdf(conteudo: Uint8Array, nomeOriginal: string, extras: Record<string, string> = {}): Response {
  return new Response(new Uint8Array(conteudo), {
    headers: {
      ...extras,
      'content-type': 'application/pdf',
      'x-content-type-options': 'nosniff',
      'content-disposition': `inline; filename="${nomeOriginal.replace(/["\\\r\n]/g, '')}"`,
    },
  })
}

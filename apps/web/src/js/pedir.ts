export type Chamar = typeof fetch

/** A frase que o servidor deu para a recusa, ou o status quando ele nao deu nenhuma. */
export async function fraseDaRecusa(resposta: Response): Promise<string> {
  const falha = (await resposta.json().catch(() => null)) as { erro?: string } | null
  return falha?.erro ?? `pedido recusado com ${resposta.status}`
}

export async function pedir(caminho: string, init: RequestInit, chamar: Chamar): Promise<Response> {
  const resposta = await chamar(caminho, init)
  if (!resposta.ok) throw new Error(await fraseDaRecusa(resposta))
  return resposta
}

export async function pedirJson<T>(caminho: string, init: RequestInit, chamar: Chamar): Promise<T> {
  return (await (await pedir(caminho, init, chamar)).json()) as T
}

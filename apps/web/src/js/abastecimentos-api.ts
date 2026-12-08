/**
 * Ligar um abastecimento avulso a uma viagem: o que a tela Abastecimentos fala com a API.
 * O sistema so sugere as viagens; quem liga e a pessoa, e a recusa do servidor (placa
 * diferente, viagem cheia, sem permissao) chega como `Error` com a frase que a tela mostra.
 */
type Chamar = typeof fetch

export type ViagemProvavel = {
  readonly id: string
  readonly data_saida: string
  readonly data_chegada: string | null
  readonly rota: string
  readonly motorista: string
  readonly veiculo: string
  readonly paradas_na_viagem: number
  /** Cabem as paradas deste abastecimento (no maximo 3 por viagem). */
  readonly cabe: boolean
  readonly mesma_rota: boolean
  readonly dentro_do_periodo: boolean
  readonly dias_de_distancia: number
}

async function pedirJson<T>(caminho: string, init: RequestInit, chamar: Chamar): Promise<T> {
  const resposta = await chamar(caminho, init)
  if (!resposta.ok) {
    const falha = (await resposta.json().catch(() => null)) as { erro?: string } | null
    throw new Error(falha?.erro ?? `pedido recusado com ${resposta.status}`)
  }
  return (await resposta.json()) as T
}

export async function listarViagensProvaveis(
  abastecimentoId: string,
  chamar: Chamar = fetch,
): Promise<readonly ViagemProvavel[]> {
  const corpo = await pedirJson<{ viagens: ViagemProvavel[] }>(
    `/api/abastecimentos/${encodeURIComponent(abastecimentoId)}/viagens-provaveis`,
    {},
    chamar,
  )
  return corpo.viagens
}

export async function vincularAViagem(
  abastecimentoId: string,
  viagemId: string,
  chamar: Chamar = fetch,
): Promise<{ readonly viagem_id: string; readonly combustivel: number; readonly paradas_na_viagem: number }> {
  return await pedirJson(
    `/api/abastecimentos/${encodeURIComponent(abastecimentoId)}/vincular`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ viagemId }) },
    chamar,
  )
}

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
  /** A viagem e do mesmo veiculo do abastecimento. */
  readonly mesma_placa: boolean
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

/** Define a rota de um abastecimento sem viagem; `null` tira a rota. */
export async function definirRota(
  abastecimentoId: string,
  rotaId: string | null,
  chamar: Chamar = fetch,
): Promise<{ readonly id: string; readonly rota: string | null }> {
  return await pedirJson(
    `/api/abastecimentos/${encodeURIComponent(abastecimentoId)}/rota`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rotaId }) },
    chamar,
  )
}

/**
 * As viagens para ESCOLHER quando a sugestao nao serve: qualquer data, da mesma placa ou de todas,
 * com busca por rota, motorista, placa ou data (as 40 mais recentes).
 */
export async function listarViagensParaEscolher(
  abastecimentoId: string,
  filtro: { readonly todasAsPlacas: boolean; readonly busca: string },
  chamar: Chamar = fetch,
): Promise<readonly ViagemProvavel[]> {
  const params = new URLSearchParams({ placas: filtro.todasAsPlacas ? "todas" : "mesma" })
  if (filtro.busca.trim() !== "") params.set("busca", filtro.busca.trim())
  const corpo = await pedirJson<{ viagens: ViagemProvavel[] }>(
    `/api/abastecimentos/${encodeURIComponent(abastecimentoId)}/viagens?${params.toString()}`,
    {},
    chamar,
  )
  return corpo.viagens
}

/** `outraPlaca` e a confirmacao explicita para ligar a viagem de outro veiculo. */
export async function vincularAViagem(
  abastecimentoId: string,
  viagemId: string,
  outraPlaca = false,
  chamar: Chamar = fetch,
): Promise<{ readonly viagem_id: string; readonly combustivel: number; readonly paradas_na_viagem: number }> {
  return await pedirJson(
    `/api/abastecimentos/${encodeURIComponent(abastecimentoId)}/vincular`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ viagemId, outraPlaca }) },
    chamar,
  )
}

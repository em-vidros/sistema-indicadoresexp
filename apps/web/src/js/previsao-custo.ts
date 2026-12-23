/**
 * Previsao de custo de uma rota antes de ela acontecer, a partir das viagens ja lancadas.
 *
 * Custo da viagem e combustivel mais diarias. Pedagio nao e campo da viagem e manutencao nao
 * e de uma rota, entao nenhum dos dois entra. So conta viagem concluida (com km) e com custo:
 * viagem em curso tem combustivel parcial e puxaria a media para baixo.
 *
 * O preco do litro informado corrige so o combustivel, pela razao entre ele e o preco medio
 * pago nos abastecimentos da mesma base no mesmo recorte. Diarias nao mudam com o diesel.
 *
 * Funcoes puras: nada aqui le tela, rede ou relogio.
 */

export type ViagemParaPrevisao = {
  readonly data: string
  readonly rota: string
  readonly placa: string
  readonly km: number | null
  readonly combustivel: number
  readonly diarias: number
  readonly carga: number
}

export type AbastecimentoParaPreco = {
  readonly data: string
  readonly litros: number
  readonly valorTotal: number
}

export type Previsao = {
  readonly viagens: number
  /** Viagens da rota no recorte que ficaram de fora: sem km ou sem custo. */
  readonly ignoradas: number
  readonly custo: number
  readonly custoMenor: number
  readonly custoMaior: number
  readonly combustivel: number
  readonly diarias: number
  readonly km: number
  readonly custoPorKm: number
  readonly cargaMedia: number
  /** Verdadeiro quando o preco informado mudou o combustivel. */
  readonly precoCorrigido: boolean
}

/** O primeiro dia (`AAAA-MM-DD`) de um recorte de `meses` contados de `hoje`. */
export function inicioDoRecorte(hoje: string, meses: number): string {
  const [ano = 0, mes = 1, dia = 1] = hoje.slice(0, 10).split('-').map(Number)
  const total = ano * 12 + (mes - 1) - meses
  const anoInicio = Math.floor(total / 12)
  const mesInicio = (total % 12) + 1
  const ultimoDia = new Date(Date.UTC(anoInicio, mesInicio, 0)).getUTCDate()
  const doisDigitos = (n: number): string => String(n).padStart(2, '0')
  return `${anoInicio}-${doisDigitos(mesInicio)}-${doisDigitos(Math.min(dia, ultimoDia))}`
}

/** O preco medio do litro pago no recorte: total gasto sobre litros. Nulo sem abastecimento. */
export function precoMedioDoLitro(abastecimentos: readonly AbastecimentoParaPreco[]): number | null {
  let litros = 0
  let total = 0
  for (const a of abastecimentos) {
    if (a.litros <= 0 || a.valorTotal <= 0) continue
    litros += a.litros
    total += a.valorTotal
  }
  return litros > 0 ? total / litros : null
}

/** A previsao da rota, ou nulo quando nenhuma viagem serve: a tela avisa em vez de inventar. */
export function preverCusto(
  viagens: readonly ViagemParaPrevisao[],
  preco: { readonly hoje: number; readonly medio: number | null } = { hoje: 0, medio: null },
): Previsao | null {
  const servem = viagens.filter((v) => (v.km ?? 0) > 0 && v.combustivel + v.diarias > 0)
  if (servem.length === 0) return null

  const corrige = preco.hoje > 0 && preco.medio !== null && preco.medio > 0
  const fator = corrige ? preco.hoje / (preco.medio as number) : 1
  const custos = servem.map((v) => v.combustivel * fator + v.diarias)
  const soma = (valores: readonly number[]): number => valores.reduce((s, x) => s + x, 0)
  const n = servem.length
  const kmTotal = soma(servem.map((v) => v.km ?? 0))
  const custoTotal = soma(custos)

  return {
    viagens: n,
    ignoradas: viagens.length - n,
    custo: custoTotal / n,
    custoMenor: Math.min(...custos),
    custoMaior: Math.max(...custos),
    combustivel: (soma(servem.map((v) => v.combustivel)) * fator) / n,
    diarias: soma(servem.map((v) => v.diarias)) / n,
    km: kmTotal / n,
    custoPorKm: custoTotal / kmTotal,
    cargaMedia: soma(servem.map((v) => v.carga)) / n,
    precoCorrigido: corrige,
  }
}

/** Custo previsto sobre o valor da carga, em %. Nulo quando a carga nao foi informada. */
export function percentualPrevisto(custo: number, carga: number): number | null {
  return carga > 0 ? (custo / carga) * 100 : null
}

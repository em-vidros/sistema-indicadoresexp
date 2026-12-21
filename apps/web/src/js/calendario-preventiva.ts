/**
 * O calendario da preventiva de motor de 2027: por placa, em que mes cai cada servico.
 *
 * Duas regras valem ao mesmo tempo e ganha a que chegar primeiro: o km do intervalo e o
 * prazo em meses. O mes de cada servico sai do ritmo de km por mes de cada placa, que a
 * Livia e a frota conhecem, e nao de uma media geral.
 *
 * O plano nao depende do km que a tela mostra hoje: ele parte de uma foto fixa (km da ultima
 * preventiva, km de 16/12/2026 e o ritmo), para que o calendario nao mude de mes toda vez
 * que um km novo entrar. O que muda o calendario e uma preventiva lancada em 2027: ela vira
 * "realizada" no mes dela e o proximo servico e recalculado a partir dela.
 *
 * Funcoes puras: nada aqui le tela, rede ou relogio.
 */

export type RegraMotor = {
  readonly km: number
  readonly meses: number
  /** O texto que a tela mostra para a regra da placa. */
  readonly rotulo: string
}

export type PlacaDoCalendario = {
  readonly placa: string
  readonly regra: RegraMotor
  /** Km e mes da ultima preventiva de motor de 2026. */
  readonly ultimoKm: number
  readonly ultimoMes: string
  /** O km em 16/12/2026, a foto de onde o calendario parte. */
  readonly kmBase: number
  /** Km por mes, o ritmo real da placa desde a ultima preventiva. */
  readonly ritmo: number
  /** O mes de 2027 (1 a 12) em que a primeira preventiva ficou marcada. */
  readonly mesPlanejado: number
  /** Por que a placa entrou nesse mes, para a Livia ler na tela. */
  readonly motivo: string
}

export type Realizada = { readonly mes: number; readonly km: number | null }

export type SituacaoDoMes = 'previsto' | 'realizado' | 'vencida'

export type CelulaDoMes = {
  readonly mes: number
  readonly situacao: SituacaoDoMes
  /** O km estimado do servico, ou o km lido do registro quando ele ja foi feito. */
  readonly km: number | null
}

export type CalendarioDaPlaca = {
  readonly placa: string
  readonly celulas: readonly CelulaDoMes[]
  /** O primeiro servico depois de dezembro de 2027. */
  readonly depoisDe2027: { readonly mes: number; readonly ano: number }
}

const REGRA_ATEGO: RegraMotor = { km: 30000, meses: 8, rotulo: '30.000 km ou 8 meses' }
const REGRA_VW: RegraMotor = { km: 20000, meses: 8, rotulo: '20.000 km ou 8 meses' }
const REGRA_ACCELO: RegraMotor = { km: 20000, meses: 6, rotulo: '20.000 km ou 6 meses' }

/**
 * A Raposa em 16/12/2026, com a regra de motor confirmada pela Livia em 17/12/2026. Os
 * dados da ultima preventiva sao os que ela informou. Placa fora desta lista fica de fora do
 * calendario: sem regra e sem ritmo conhecidos nao ha o que projetar.
 */
export const PLANO_2027_RAPOSA: readonly PlacaDoCalendario[] = [
  { placa: 'SMQ2I80', regra: REGRA_ACCELO, ultimoKm: 40000, ultimoMes: 'jun/26', kmBase: 60596, ritmo: 3400, mesPlanejado: 1, motivo: 'já vencida: passou de 20.000 km' },
  { placa: 'SMP6F86', regra: REGRA_ATEGO, ultimoKm: 139720, ultimoMes: 'jul/26', kmBase: 166007, ritmo: 5260, mesPlanejado: 1, motivo: 'chega perto de 30.000 km no fim de janeiro' },
  { placa: 'SMW0B96', regra: REGRA_ATEGO, ultimoKm: 98067, ultimoMes: 'ago/26', kmBase: 120234, ritmo: 5500, mesPlanejado: 2, motivo: 'passou de janeiro para fevereiro; limite perto de 1º/fev' },
  { placa: 'PTV0006', regra: REGRA_ATEGO, ultimoKm: 408413, ultimoMes: 'jun/26', kmBase: 431924, ritmo: 3900, mesPlanejado: 2, motivo: 'km e prazo chegam juntos em fevereiro' },
  { placa: 'ROW3A87', regra: REGRA_VW, ultimoKm: 201858, ultimoMes: 'ago/26', kmBase: 216623, ritmo: 3700, mesPlanejado: 2, motivo: 'limite de 20.000 km do manual da VW no fim de janeiro' },
  { placa: 'PTT0004', regra: REGRA_ACCELO, ultimoKm: 365321, ultimoMes: 'set/26', kmBase: 371277, ritmo: 2000, mesPlanejado: 3, motivo: 'por prazo (6 meses)' },
  { placa: 'SMO2J13', regra: REGRA_ATEGO, ultimoKm: 147629, ultimoMes: 'ago/26', kmBase: 159833, ritmo: 3050, mesPlanejado: 4, motivo: 'por prazo (8 meses)' },
]

const REGRA_CARGO: RegraMotor = { km: 18000, meses: 6, rotulo: '18.000 km ou 6 meses' }
const REGRA_VW_ITZ: RegraMotor = { km: 20000, meses: 6, rotulo: '20.000 km ou 6 meses' }
const REGRA_ACCELO_ITZ: RegraMotor = { km: 10000, meses: 4, rotulo: '10.000 km ou 4 meses' }

/**
 * A Imperatriz. Diferente da Raposa, o km de 16/12/2026 aqui e ESTIMADO (ultimo km mais o ritmo
 * de 2026 vezes os meses desde a ultima preventiva), porque a leitura real ainda nao chegou. Os
 * meses do plano dela foram refeitos pelo km: o Cargo segue o manual da Ford (18.000 km, tabela
 * severo/urbano), a VW o do fabricante (20.000 km, Grupo III) e os Accelos ficam na regra mais
 * rigida dela (10.000 km ou 4 meses; o manual permite ate 45.000 km). Quando o km real entrar,
 * trocar `kmBase` e `ritmo` de cada placa.
 */
export const PLANO_2027_IMPERATRIZ: readonly PlacaDoCalendario[] = [
  { placa: 'NXD4H26', regra: REGRA_CARGO, ultimoKm: 574168, ultimoMes: 'ago/26', kmBase: 600088, ritmo: 5760, mesPlanejado: 1, motivo: 'já passou de 18.000 km (estimado)' },
  { placa: 'NXB2H55', regra: REGRA_CARGO, ultimoKm: 562215, ultimoMes: 'ago/26', kmBase: 588855, ritmo: 5920, mesPlanejado: 1, motivo: 'já passou de 18.000 km (estimado)' },
  { placa: 'SND9C34', regra: REGRA_VW_ITZ, ultimoKm: 61125, ultimoMes: 'ago/26', kmBase: 84795, ritmo: 5260, mesPlanejado: 1, motivo: 'já passou de 20.000 km (estimado)' },
  { placa: 'SMR2H61', regra: REGRA_ACCELO_ITZ, ultimoKm: 100373, ultimoMes: 'ago/26', kmBase: 113873, ritmo: 3000, mesPlanejado: 1, motivo: 'já passou do prazo de 4 meses (estimado)' },
  { placa: 'DMG9D41', regra: REGRA_ACCELO_ITZ, ultimoKm: 184705, ultimoMes: 'nov/26', kmBase: 190105, ritmo: 3600, mesPlanejado: 1, motivo: '10.000 km por volta do fim de janeiro' },
  { placa: 'ROW4J37', regra: REGRA_VW_ITZ, ultimoKm: 222634, ultimoMes: 'nov/26', kmBase: 230284, ritmo: 5100, mesPlanejado: 2, motivo: '20.000 km por volta do fim de fevereiro' },
]

/** O plano de cada base. Base sem plano mostra o aviso na tela. */
export function planoDaBase(base: string): readonly PlacaDoCalendario[] {
  if (base === 'Raposa') return PLANO_2027_RAPOSA
  if (base === 'Imperatriz') return PLANO_2027_IMPERATRIZ
  return []
}

/**
 * Quantos meses ate o proximo servico, a partir de um servico feito. Vale o menor entre o
 * intervalo de km e o prazo, arredondado ao mes mais proximo. Se o arredondamento passaria
 * mais de 2,5% do limite de km, antecipa um mes: preferimos trocar antes a trocar depois do
 * limite do fabricante. Nunca menos que um mes.
 */
export function mesesAteOProximo(regra: RegraMotor, ritmo: number): number {
  if (ritmo <= 0) return regra.meses
  const intervalo = Math.min(regra.km / ritmo, regra.meses)
  let meses = Math.round(intervalo)
  if (meses * ritmo > regra.km * 1.025) meses = Math.floor(intervalo)
  return Math.max(1, meses)
}

/** O km estimado no primeiro dia do mes `mes` de 2027, contado a partir de meados de dez/26. */
function kmNoInicioDoMes(placa: PlacaDoCalendario, mes: number): number {
  return placa.kmBase + placa.ritmo * (mes - 0.5)
}

function estaVencida(placa: PlacaDoCalendario): boolean {
  return placa.kmBase - placa.ultimoKm >= placa.regra.km
}

/**
 * O calendario de 2027 de uma placa. `realizadas` sao as preventivas de motor ja lancadas em
 * 2027, cada uma com o mes (1 a 12) e o km do registro. Com elas, o servico planejado do
 * mesmo mes deixa de ser "previsto", e os proximos saem da ultima realizada.
 */
export function calendarioDaPlaca(
  placa: PlacaDoCalendario,
  realizadas: readonly Realizada[] = [],
): CalendarioDaPlaca {
  const feitas = [...realizadas]
    .filter((r) => Number.isInteger(r.mes) && r.mes >= 1 && r.mes <= 12)
    .sort((a, b) => a.mes - b.mes)
  const celulas = new Map<number, CelulaDoMes>()
  for (const r of feitas) {
    celulas.set(r.mes, { mes: r.mes, situacao: 'realizado', km: r.km })
  }

  const ultima = feitas[feitas.length - 1]
  const passo = mesesAteOProximo(placa.regra, placa.ritmo)
  let mes: number
  let km: number
  if (ultima === undefined) {
    mes = placa.mesPlanejado
    km = kmNoInicioDoMes(placa, mes)
    celulas.set(mes, { mes, situacao: estaVencida(placa) ? 'vencida' : 'previsto', km: Math.round(km) })
  } else {
    mes = ultima.mes + passo
    km = (ultima.km ?? kmNoInicioDoMes(placa, ultima.mes)) + placa.ritmo * passo
    if (mes <= 12) celulas.set(mes, { mes, situacao: 'previsto', km: Math.round(km) })
  }

  let atual = mes
  let kmProjetado = km
  while (atual <= 12) {
    atual += passo
    kmProjetado += placa.ritmo * passo
    if (atual <= 12) celulas.set(atual, { mes: atual, situacao: 'previsto', km: Math.round(kmProjetado) })
  }
  const depoisDe2027 = { mes: ((atual - 1) % 12) + 1, ano: 2027 + Math.floor((atual - 1) / 12) }

  return {
    placa: placa.placa,
    celulas: [...celulas.values()].sort((a, b) => a.mes - b.mes),
    depoisDe2027,
  }
}

/** Quantos servicos de motor caem em cada mes, na frota toda: a carga da oficina. */
export function cargaPorMes(calendarios: readonly CalendarioDaPlaca[]): readonly number[] {
  const carga = Array.from({ length: 12 }, () => 0)
  for (const cal of calendarios) {
    for (const c of cal.celulas) carga[c.mes - 1] = (carga[c.mes - 1] ?? 0) + 1
  }
  return carga
}

/**
 * O mes (1 a 12) de uma data `AAAA-MM-DD` em 2027, ou nulo quando a data e de outro ano ou
 * nao e uma data. Cada registro de manutencao traz a data em texto, e e daqui que a tela
 * decide em que coluna a preventiva lancada aparece.
 */
export function mesDe2027(data: string | null): number | null {
  const achado = /^(\d{4})-(\d{2})-\d{2}/.exec(data ?? '')
  if (achado === null || achado[1] !== '2027') return null
  const mes = Number(achado[2])
  return mes >= 1 && mes <= 12 ? mes : null
}

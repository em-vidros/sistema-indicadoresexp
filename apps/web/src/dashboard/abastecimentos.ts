/**
 * Os abastecimentos como a tela Abastecimentos os mostra: uma linha por abastecimento (e nao
 * uma por parada), com a rota e a viagem de origem. So conta e agrupa, sem tela e sem rede,
 * para testar de graca.
 *
 * A API devolve uma linha por parada, todas com o id do abastecimento. Aqui elas se juntam:
 * litros e total somam, os postos viram uma lista e o km e o maior do abastecimento.
 *
 * "Sem viagem" e o abastecimento sem `viagem_id`: lancado avulso, na aba Abastecimento do
 * Registrar. So ele pode ser ligado a uma viagem; o que nasceu dentro da viagem ja esta ligado.
 */
import type { Cell } from 'write-excel-file/universal'
import { dataDoExcel } from './excel-viagens.ts'
import { numero, texto } from './dominio.ts'
import type { Item } from './dominio.ts'

type Abastecimento = Extract<Item, { tipo: 'abastecimento' }>
type Viagem = Extract<Item, { tipo: 'viagem' }>

export type LinhaDeAbastecimento = {
  /** O id do abastecimento (o cabecalho), que e o que a ligacao a uma viagem usa. */
  readonly id: string
  readonly base: string
  readonly data: string
  readonly placa: string
  readonly motorista: string
  /** Vazio quando o abastecimento foi lancado sem rota. */
  readonly rota: string
  readonly viagemId: string | null
  /** A viagem de origem em uma frase ("12/11 · PINHEIRO"), ou vazio quando nao esta ligado. */
  readonly viagem: string
  readonly postos: readonly string[]
  readonly paradas: number
  readonly litros: number
  readonly total: number
  /** O valor medio do litro (total / litros), ou nulo sem litros. */
  readonly valorMedioDoLitro: number | null
  readonly km: number
}

function diaMes(data: string): string {
  const [, mes, dia] = data.split('-')
  return dia === undefined || mes === undefined ? data : `${dia}/${mes}`
}

/** Junta as paradas num abastecimento so, do mais recente para o mais antigo. */
export function agruparAbastecimentos(
  itens: readonly Item[],
  viagens: readonly Viagem[],
): LinhaDeAbastecimento[] {
  const daViagem = new Map<string, Viagem>()
  for (const v of viagens) {
    const id = texto(v.bruto, 'id')
    if (id !== '') daViagem.set(id, v)
  }

  const grupos = new Map<string, { primeira: Abastecimento; paradas: Abastecimento[] }>()
  for (const item of itens) {
    if (item.tipo !== 'abastecimento') continue
    const id = texto(item.bruto, 'abastecimento_id') || texto(item.bruto, 'id')
    if (id === '') continue
    const grupo = grupos.get(id)
    if (grupo === undefined) grupos.set(id, { primeira: item, paradas: [item] })
    else grupo.paradas.push(item)
  }

  const linhas: LinhaDeAbastecimento[] = []
  for (const [id, { primeira, paradas }] of grupos) {
    const b = primeira.bruto
    const viagemId = texto(b, 'viagem_id') || null
    const origem = viagemId === null ? undefined : daViagem.get(viagemId)
    const litros = paradas.reduce((soma, p) => soma + p.litros, 0)
    const total = paradas.reduce((soma, p) => soma + p.valorTotal, 0)
    const ordenadas = [...paradas].sort((a, c) => numero(a.bruto, 'ordem') - numero(c.bruto, 'ordem'))
    linhas.push({
      id,
      base: primeira.base,
      data: primeira.data,
      placa: primeira.placa,
      motorista: texto(b, 'motorista'),
      rota: texto(b, 'rota'),
      viagemId,
      viagem: origem === undefined ? '' : `${diaMes(origem.dataSaida)} · ${origem.rota}`,
      postos: ordenadas.map((p) => texto(p.bruto, 'posto')).filter((posto) => posto !== ''),
      paradas: paradas.length,
      litros,
      total,
      valorMedioDoLitro: litros > 0 ? total / litros : null,
      km: Math.max(0, ...paradas.map((p) => p.km)),
    })
  }
  return linhas.sort((a, b) => (b.data || '').localeCompare(a.data || '') || b.id.localeCompare(a.id))
}

export type FiltroDeVinculo = 'todos' | 'sem_viagem' | 'com_viagem'

export function filtrarLinhas(
  linhas: readonly LinhaDeAbastecimento[],
  vinculo: FiltroDeVinculo,
  busca: string,
): LinhaDeAbastecimento[] {
  const alvo = busca.trim().toLowerCase()
  return linhas.filter((l) => {
    if (vinculo === 'sem_viagem' && l.viagemId !== null) return false
    if (vinculo === 'com_viagem' && l.viagemId === null) return false
    if (alvo === '') return true
    return `${l.placa} ${l.motorista} ${l.rota} ${l.viagem} ${l.postos.join(' ')} ${l.base}`.toLowerCase().includes(alvo)
  })
}

export type TotaisDeAbastecimento = {
  readonly quantidade: number
  readonly litros: number
  readonly total: number
  readonly semViagem: number
  readonly litrosSemViagem: number
}

export function totaisDeAbastecimento(linhas: readonly LinhaDeAbastecimento[]): TotaisDeAbastecimento {
  const sem = linhas.filter((l) => l.viagemId === null)
  return {
    quantidade: linhas.length,
    litros: linhas.reduce((soma, l) => soma + l.litros, 0),
    total: linhas.reduce((soma, l) => soma + l.total, 0),
    semViagem: sem.length,
    litrosSemViagem: sem.reduce((soma, l) => soma + l.litros, 0),
  }
}

export const COLUNAS_DO_EXCEL_DE_ABASTECIMENTO: ReadonlyArray<readonly [string, number]> = [
  ['Data', 12], ['Base', 12], ['Placa', 12], ['Motorista', 28], ['Rota', 24], ['Viagem de origem', 26],
  ['Posto(s)', 28], ['Litros', 10], ['Valor médio do litro', 18], ['Total (R$)', 14], ['Km hodômetro', 14],
]

/** Numero que pode nao existir: celula vazia, e nao zero. */
function numeroOuVazio(valor: number | null, format: string): Cell {
  return valor === null ? null : { value: valor, format }
}

export function linhaDoExcelDeAbastecimento(l: LinhaDeAbastecimento): Cell[] {
  return [
    dataDoExcel(l.data),
    l.base || null,
    l.placa || null,
    l.motorista || null,
    l.rota || null,
    l.viagem || 'Sem viagem',
    l.postos.length === 0 ? null : l.postos.join(' | '),
    numeroOuVazio(l.litros, '#,##0.00'),
    numeroOuVazio(l.valorMedioDoLitro, '"R$" #,##0.000'),
    numeroOuVazio(l.total, '"R$" #,##0.00'),
    numeroOuVazio(l.km > 0 ? l.km : null, '#,##0'),
  ]
}

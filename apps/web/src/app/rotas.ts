/**
 * As doze telas do app, numa tabela.
 *
 * A tabela e a unica fonte: a sidebar sai dela, o roteador sai dela, o titulo da aba sai
 * dela e o pedaco de JavaScript de cada tela sai do `carregar` dela. Uma linha nova aqui
 * ja nasce navegavel, no grupo certo e com o chunk proprio, sem tocar em nada abaixo.
 *
 * `comFiltros` marca as quatro telas do Painel, as unicas que dividem base e periodo pela
 * query string. Nas outras a casca mostra a base da sessao, que nao filtra nada.
 *
 * `exige` e o nome de uma capacidade da sessao, e ele existe para a linha da tabela ser
 * tambem a regra de quem ve a tela. Com a regra escrita fora daqui, uma tela nova entraria
 * na sidebar de todo mundo ate alguem lembrar de acrescentar um if noutro arquivo.
 *
 * Cada `carregar` e um `import()` literal de proposito. O Rollup so sabe fatiar o bundle
 * quando o caminho esta escrito na chamada; montado com template ele empacota a pasta
 * inteira e as onze telas voltam a viajar juntas.
 */
import type { ComponentType } from 'react'
import {
  ArrowLeftRight,
  ClockRewind,
  Database,
  Dollar,
  FileText,
  Gauge,
  Home,
  Layers,
  Notes,
  PencilEdit,
  Percentage,
  RefreshClockwise,
  Route,
  Users,
  Wrench,
} from '../geist/icones.tsx'
import type { Desenho } from '../geist/icones.tsx'
import { CAMINHOS } from './caminhos.ts'
import type { Caminho } from './caminhos.ts'
import type { Capacidade, Capacidades } from './dados.ts'

export type Grupo = 'Painel' | 'Registros' | 'Gestão'

export const GRUPOS: readonly Grupo[] = ['Painel', 'Registros', 'Gestão']

export type Rota = {
  readonly id: string
  readonly caminho: Caminho
  readonly titulo: string
  readonly grupo: Grupo
  readonly icone: Desenho
  /** So as do Painel dividem base e periodo, e so elas levam a query no href. */
  readonly comFiltros: boolean
  /** A capacidade sem a qual a tela nao aparece. Ausente quer dizer "todo mundo ve". */
  readonly exige?: Capacidade
  readonly carregar: () => Promise<{ readonly default: ComponentType }>
}

export const ROTAS: readonly Rota[] = [
  {
    id: 'visao-geral',
    caminho: '/visao-geral',
    titulo: 'Visão geral',
    grupo: 'Painel',
    icone: Home,
    comFiltros: true,
    exige: 'veGestao',
    carregar: () => import('../telas/dashboard-semanal.tsx'),
  },
  {
    id: 'viagens',
    caminho: '/viagens',
    titulo: 'Viagens',
    grupo: 'Painel',
    icone: Route,
    comFiltros: true,
    exige: 'veGestao',
    carregar: () => import('../telas/viagens.tsx'),
  },
  {
    id: 'abastecimentos',
    caminho: '/abastecimentos',
    titulo: 'Abastecimentos',
    grupo: 'Painel',
    icone: Dollar,
    comFiltros: true,
    exige: 'veGestao',
    carregar: () => import('../telas/abastecimentos.tsx'),
  },
  {
    id: 'rotas',
    caminho: '/rotas',
    titulo: 'Rotas',
    grupo: 'Painel',
    icone: ArrowLeftRight,
    comFiltros: true,
    exige: 'veGestao',
    carregar: () => import('../telas/rotas.tsx'),
  },
  {
    id: 'frota',
    caminho: '/frota',
    titulo: 'Frota',
    grupo: 'Painel',
    icone: Gauge,
    comFiltros: true,
    exige: 'veGestao',
    carregar: () => import('../telas/frota.tsx'),
  },
  {
    id: 'previsao',
    caminho: '/previsao',
    titulo: 'Previsão de custo',
    grupo: 'Painel',
    icone: Percentage,
    comFiltros: false,
    exige: 'veGestao',
    carregar: () => import('../telas/previsao-custo.tsx'),
  },
  {
    id: 'registrar',
    caminho: '/registrar',
    titulo: 'Registrar rota',
    grupo: 'Registros',
    icone: PencilEdit,
    comFiltros: false,
    carregar: () => import('../telas/registrar.tsx'),
  },
  {
    id: 'manutencao',
    caminho: '/manutencao',
    titulo: 'Manutenção',
    grupo: 'Registros',
    icone: Wrench,
    comFiltros: false,
    carregar: () => import('../telas/manutencao.tsx'),
  },
  {
    id: 'documentos',
    caminho: '/documentos',
    titulo: 'Documentos',
    grupo: 'Registros',
    icone: FileText,
    comFiltros: false,
    carregar: () => import('../telas/documentos.tsx'),
  },
  {
    id: 'atas',
    caminho: '/atas',
    titulo: 'Atas de reunião',
    grupo: 'Gestão',
    icone: Notes,
    comFiltros: false,
    carregar: () => import('../telas/atas.tsx'),
  },
  {
    id: 'integracoes',
    caminho: '/integracoes',
    titulo: 'Integrações',
    grupo: 'Gestão',
    icone: Layers,
    comFiltros: false,
    carregar: () => import('../telas/integracoes.tsx'),
  },
  {
    id: 'cadastro',
    caminho: '/cadastro',
    titulo: 'Cadastro',
    grupo: 'Gestão',
    icone: Database,
    comFiltros: false,
    carregar: () => import('../telas/cadastro.tsx'),
  },
  {
    id: 'usuarios',
    caminho: '/usuarios',
    titulo: 'Usuários',
    grupo: 'Gestão',
    icone: Users,
    comFiltros: false,
    exige: 'gerenciaUsuarios',
    carregar: () => import('../telas/usuarios.tsx'),
  },
  {
    id: 'atividades',
    caminho: '/atividades',
    titulo: 'Atividades',
    grupo: 'Gestão',
    icone: ClockRewind,
    comFiltros: false,
    exige: 'gerenciaUsuarios',
    carregar: () => import('../telas/atividades.tsx'),
  },
  {
    id: 'pneus',
    caminho: '/pneus',
    titulo: 'Controle de pneus',
    grupo: 'Registros',
    icone: RefreshClockwise,
    comFiltros: false,
    carregar: () => import('../telas/pneus.tsx'),
  },
]

// A lista que o servidor le e esta tabela tem que cobrir os mesmos caminhos. O tipo ja
// recusa um caminho inventado; o que falta e o caminho esquecido, e ele estoura aqui,
// no carregamento do modulo, e nao numa tela que abre em 404 sem ninguem entender.
const cobertos = new Set<string>(ROTAS.map((rota) => rota.caminho))
const semRota = CAMINHOS.filter((caminho) => !cobertos.has(caminho))
if (semRota.length > 0) throw new Error(`caminho sem rota: ${semRota.join(', ')}`)

export function rotaDe(caminho: string): Rota | null {
  return ROTAS.find((rota) => rota.caminho === caminho) ?? null
}

/**
 * A sessao ainda nao chegou vale como "nao pode".
 *
 * O outro jeito, mostrar tudo enquanto carrega e tirar depois, pisca um item que some
 * debaixo do cursor de quem ja estava indo clicar nele, e o clique cai numa tela que a
 * pessoa nao pode ver. Escondendo primeiro, a sidebar so cresce, e ninguem clica no que
 * ainda nao estava la.
 */
export function liberada(rota: Rota, capacidades: Capacidades | null): boolean {
  if (rota.exige === undefined) return true
  return capacidades !== null && capacidades[rota.exige]
}

import { describe, expect, test } from 'bun:test'
import {
  agruparAbastecimentos,
  filtrarLinhas,
  linhaDoExcelDeAbastecimento,
  totaisDeAbastecimento,
} from '../src/dashboard/abastecimentos.ts'
import { lerItem } from '../src/dashboard/dominio.ts'
import type { Item } from '../src/dashboard/dominio.ts'
import {
  definirRota,
  listarViagensParaEscolher,
  listarViagensProvaveis,
  vincularAViagem,
} from '../src/js/abastecimentos-api.ts'

type Viagem = Extract<Item, { tipo: 'viagem' }>

const viagem = (id: string, saida: string, rota: string): Viagem => {
  const item = lerItem({
    tipo: 'viagem', id, base: 'Imperatriz', data_saida: saida, registrado_em: `${saida}T12:00:00.000Z`,
    motorista: 'Nataniel', veiculo: 'DMG9D41', rota, km_saida: 1000, km_chegada: 1200, km_rodados: 200,
    valor_carga: 10000, combustivel: 500, diarias: 0, custo_viagem: 500,
  } as never)
  if (item.tipo !== 'viagem') throw new Error('nao e viagem')
  return item
}

const parada = (abastecimentoId: string, extra: Record<string, unknown>): Item =>
  lerItem({
    tipo: 'abastecimento', base: 'Imperatriz', abastecimento_id: abastecimentoId, id: `${abastecimentoId}-${extra['ordem']}`,
    data: '2026-12-02', placa: 'DMG9D41', motorista: 'Nataniel', rota: null, viagem_id: null, ordem: 1,
    litros: 100, vl_litro: 7, valor_total: 700, km: 1500, posto: 'Posto A', registrado_em: '2026-12-02T12:00:00.000Z',
    ...extra,
  } as never)

describe('os abastecimentos em linhas, com rota e viagem de origem', () => {
  const viagens = [viagem('v1', '2026-12-01', 'PARAUAPEBAS')]
  const itens = [
    parada('a1', { ordem: 1 }),
    parada('a2', { ordem: 1, viagem_id: 'v1', rota: 'PARAUAPEBAS', litros: 50, valor_total: 350, posto: 'X' }),
    parada('a2', { ordem: 2, viagem_id: 'v1', rota: 'PARAUAPEBAS', litros: 30, valor_total: 240, posto: 'Y', km: 1700 }),
    parada('a3', { ordem: 1, data: '2026-12-05', viagem_id: 'viagem-fora-da-lista', rota: 'IMPERATRIZ' }),
  ]

  test('caminho feliz: uma linha por abastecimento, as paradas somadas e a viagem de origem dita', () => {
    const linhas = agruparAbastecimentos(itens, viagens)
    expect(linhas).toHaveLength(3)
    const a2 = linhas.find((l) => l.id === 'a2')!
    expect(a2).toMatchObject({ paradas: 2, litros: 80, total: 590, km: 1700, rota: 'PARAUAPEBAS', viagemId: 'v1' })
    expect(a2.postos).toEqual(['X', 'Y'])
    expect(a2.viagem).toBe('01/12 · PARAUAPEBAS')
    expect(a2.valorMedioDoLitro).toBeCloseTo(590 / 80, 6)
  })

  test('o avulso fica sem viagem e sem rota, e a ordem é do mais recente para o mais antigo', () => {
    const linhas = agruparAbastecimentos(itens, viagens)
    expect(linhas.map((l) => l.data)).toEqual(['2026-12-05', '2026-12-02', '2026-12-02'])
    const a1 = linhas.find((l) => l.id === 'a1')!
    expect(a1).toMatchObject({ viagemId: null, viagem: '', rota: '' })
  })

  test('viagem de origem fora da lista carregada continua ligada, só sem o texto da viagem', () => {
    const a3 = agruparAbastecimentos(itens, viagens).find((l) => l.id === 'a3')!
    expect(a3.viagemId).toBe('viagem-fora-da-lista')
    expect(a3.viagem).toBe('')
  })

  test('filtros: só os sem viagem, só os com viagem e a busca por placa, rota ou posto', () => {
    const linhas = agruparAbastecimentos(itens, viagens)
    expect(filtrarLinhas(linhas, 'sem_viagem', '').map((l) => l.id)).toEqual(['a1'])
    expect(filtrarLinhas(linhas, 'com_viagem', '').map((l) => l.id).sort()).toEqual(['a2', 'a3'])
    expect(filtrarLinhas(linhas, 'todos', 'parauapebas').map((l) => l.id)).toEqual(['a2'])
    // "Posto A" é o posto do a1 e do a3; o a2 passou por "X" e "Y".
    expect(filtrarLinhas(linhas, 'todos', 'posto a').map((l) => l.id)).toEqual(['a3', 'a1'])
    expect(filtrarLinhas(linhas, 'todos', ' PTV ')).toEqual([])
    expect(filtrarLinhas(linhas, 'todos', 'nada disso')).toEqual([])
  })

  test('os totais separam o que está sem viagem', () => {
    const totais = totaisDeAbastecimento(agruparAbastecimentos(itens, viagens))
    expect(totais).toMatchObject({ quantidade: 3, litros: 280, semViagem: 1, litrosSemViagem: 100 })
    expect(totais.total).toBeCloseTo(700 + 590 + 700, 6)
  })

  test('falha: sem abastecimentos dá zeros, e linha sem id é ignorada', () => {
    expect(agruparAbastecimentos([], [])).toEqual([])
    expect(totaisDeAbastecimento([])).toMatchObject({ quantidade: 0, litros: 0, total: 0, semViagem: 0 })
    const semId = lerItem({ tipo: 'abastecimento', base: 'Imperatriz', data: '2026-12-02', placa: 'X' } as never)
    expect(agruparAbastecimentos([semId], [])).toEqual([])
  })

  test('o Excel leva o texto "Sem viagem" para os avulsos e celula vazia onde falta numero', () => {
    const [a1] = agruparAbastecimentos([parada('a1', { ordem: 1, km: 0 })], [])
    const linha = linhaDoExcelDeAbastecimento(a1!)
    expect(linha[5]).toBe('Sem viagem')
    expect(linha[4]).toBeNull()
    expect(linha[10]).toBeNull()
    expect((linha[7] as { value: number }).value).toBe(100)
  })
})

describe('a tela Abastecimentos fala com a API', () => {
  test('busca as viagens prováveis e liga, e a recusa do servidor chega com a frase dele', async () => {
    const pedidos: Array<{ url: string; metodo: string | undefined; corpo: unknown }> = []
    const chamar = async (recurso: string | URL | Request, init?: RequestInit) => {
      pedidos.push({ url: recurso.toString(), metodo: init?.method, corpo: init?.body === undefined ? null : JSON.parse(String(init.body)) })
      return recurso.toString().endsWith('/vincular')
        ? Response.json({ viagem_id: 'v1', combustivel: 700, paradas_na_viagem: 1 })
        : Response.json({ viagens: [] })
    }
    expect(await listarViagensProvaveis('a1', chamar)).toEqual([])
    expect((await vincularAViagem('a1', 'v1', false, chamar)).combustivel).toBe(700)
    expect(pedidos).toEqual([
      { url: '/api/abastecimentos/a1/viagens-provaveis', metodo: undefined, corpo: null },
      { url: '/api/abastecimentos/a1/vincular', metodo: 'POST', corpo: { viagemId: 'v1', outraPlaca: false } },
    ])

    const recusa = async () => Response.json({ erro: 'A placa do abastecimento é diferente da placa da viagem.' }, { status: 400 })
    await expect(vincularAViagem('a1', 'v9', false, recusa)).rejects.toThrow('placa do abastecimento é diferente')
  })

  test('escolher qualquer viagem: busca e todas as placas vão na query, e a confirmação de outra placa vai no corpo', async () => {
    const pedidos: Array<{ url: string; corpo: unknown }> = []
    const chamar = async (recurso: string | URL | Request, init?: RequestInit) => {
      pedidos.push({ url: recurso.toString(), corpo: init?.body === undefined ? null : JSON.parse(String(init.body)) })
      return Response.json({ viagens: [], viagem_id: 'v2', combustivel: 1, paradas_na_viagem: 1 })
    }
    await listarViagensParaEscolher('a1', { todasAsPlacas: false, busca: '' }, chamar)
    await listarViagensParaEscolher('a1', { todasAsPlacas: true, busca: ' pinheiro ' }, chamar)
    await vincularAViagem('a1', 'v2', true, chamar)
    expect(pedidos).toEqual([
      { url: '/api/abastecimentos/a1/viagens?placas=mesma', corpo: null },
      { url: '/api/abastecimentos/a1/viagens?placas=todas&busca=pinheiro', corpo: null },
      { url: '/api/abastecimentos/a1/vincular', corpo: { viagemId: 'v2', outraPlaca: true } },
    ])
  })

  test('definir a rota vai por POST, e rotaId nulo tira a rota', async () => {
    const corpos: unknown[] = []
    const chamar = async (_: string | URL | Request, init?: RequestInit) => {
      corpos.push(JSON.parse(String(init?.body)))
      return Response.json({ id: 'a1', rota: null })
    }
    await definirRota('a1', 'rota-1', chamar)
    await definirRota('a1', null, chamar)
    expect(corpos).toEqual([{ rotaId: 'rota-1' }, { rotaId: null }])
  })
})

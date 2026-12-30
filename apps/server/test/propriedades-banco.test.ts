/**
 * Cada defeito de gravacao ja consertado, dito como regra e conferido contra o Postgres com
 * entradas e sequencias sorteadas. Os lancamentos ficam em 2031, longe dos outros testes.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ISSUER_SENHA, PROVEDOR_SENHA } from '@ind/auth'
import { aceitarConvite, criarConvite, criarUsuario, novoSaldo } from '@ind/db'
import type { TipoDeMovimento } from '@ind/db'
import fc from 'fast-check'
import { cookieDaLivia, db, pedir, sql } from './ajuda.ts'

let cookie = ''
beforeAll(async () => {
  cookie = await cookieDaLivia()
})

async function limpar() {
  await sql`delete from abastecimento where data >= '2030-01-01'`
  await sql`delete from viagem where data_saida >= '2030-01-01'`
  await sql`delete from manutencao where data_entrada >= '2030-01-01'`
  await sql`delete from quebra where data >= '2030-01-01'`
  await sql`delete from fechamento_mensal where mes >= '2030-01-01'`
  await sql`delete from estoque_pneu_movimento where estoque_id in (select id from estoque_pneu where medida like 'ZZ-PROP%')`
  await sql`delete from estoque_pneu where medida like 'ZZ-PROP%'`
}
afterAll(limpar)

const chamar = (metodo: string, caminho: string, corpo?: unknown) => pedir(caminho, {
  method: metodo,
  headers: { cookie, 'content-type': 'application/json' },
  ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
})
const lancar = (...registros: unknown[]) => chamar('POST', '/api/registros', { registros })

async function idDe(resposta: Response): Promise<string> {
  expect(resposta.status).toBe(201)
  return ((await resposta.json()) as Array<{ id: string }>)[0]!.id
}

const viagem = {
  tipo: 'viagem', base: 'Raposa', data_saida: '2031-03-10', hora_saida: '08:00', data_chegada: '2031-03-10',
  hora_prevista: '18:00', data_prevista: '2031-03-10', hora_chegada: '18:30', motorista: 'Anderson Penha Dos Anjos',
  veiculo: 'PTV0006', rota: 'PINHEIRO', km_saida: 1000, km_chegada: 1200, valor_carga: 10000, combustivel: 500,
  diarias: 200, m2: 50, peso_kg: 1000, observacao: '',
}
const abastecimento = {
  tipo: 'abastecimento', base: 'Raposa', data: '2031-03-10', placa: 'PTV0006', motorista: 'Anderson Penha Dos Anjos',
  rota: 'PINHEIRO', litros: 10, vl_litro: 6, km: 1100, posto: 'P', slot: null, viagem_longa: false,
}
const manutencao = {
  tipo: 'manutencao', base: 'Raposa', tipo_manutencao: 'corretiva', data_programada: null, data_entrada: '2031-03-10',
  hora_entrada: '08:00', data_saida: '2031-03-11', hora_saida: '09:00', placa: 'PTV0006', servico: 'Troca de óleo',
  valor: 10, km_odometro: 1000, fornecedor: 'F',
}
const quebra = { tipo: 'quebra', base: 'Raposa', data: '2031-03-10', m2_expedido: 10, m2_quebrado: 1, observacao: '' }

const parada = fc.record({
  litros: fc.integer({ min: 1, max: 50_000 }).map((n) => n / 100),
  vl_litro: fc.integer({ min: 0, max: 9_999 }).map((n) => n / 1000),
  posto: fc.constantFrom('A', 'B', 'C'),
  km: fc.option(fc.integer({ min: 1, max: 900_000 })),
})
const paradas = fc.array(parada, { maxLength: 3 })

describe('o que a pessoa manda', () => {
  // Custo zero, data que nao existe, quarta parada e numero grande demais ja subiram como 500.
  test('nenhum campo trocado por qualquer valor derruba o servidor', async () => {
    const semNulo = fc.string({ unit: 'grapheme' })
    const valor = fc.oneof(
      semNulo, fc.double(), fc.integer(), fc.boolean(), fc.constant(null),
      fc.constantFrom('2031-02-31', '0000-01-01', '9999-12-31', '24:00', '23:59', 1e15, 1e-9, -1, 0, 2 ** 31, [], {}),
    )
    const modelo = fc.constantFrom<Record<string, unknown>>(viagem, abastecimento, manutencao, quebra)
    await fc.assert(fc.asyncProperty(modelo, fc.array(fc.tuple(fc.nat(99), valor), { minLength: 1, maxLength: 3 }), async (molde, trocas) => {
      const corpo = { ...molde }
      const campos = Object.keys(molde)
      for (const [i, v] of trocas) corpo[campos[i % campos.length]!] = v
      const { status } = await lancar(corpo)
      expect([201, 400, 403]).toContain(status)
    }), { numRuns: 300 })
  }, 60_000)

  test('custo zero so passa em rota local', async () => {
    const rotas = await sql<{ nome: string; local: boolean }[]>`
      select r.nome, r.local from rota r join base b on b.id = r.base_id where b.nome = 'Raposa'`
    expect(rotas.some((r) => r.local) && rotas.some((r) => !r.local)).toBe(true)
    for (const r of rotas) {
      expect((await lancar({ ...viagem, rota: r.nome, combustivel: 0, diarias: 0 })).status).toBe(r.local ? 201 : 400)
    }
  })
})

describe('viagem com ate 3 abastecimentos', () => {
  // Tirar o abastecimento e por de novo batia no indice unico e dava 500.
  test('qualquer sequencia de edicoes termina com as paradas da ultima, e cada uma troca o ETag', async () => {
    await fc.assert(fc.asyncProperty(paradas, fc.array(paradas, { minLength: 1, maxLength: 4 }), async (inicio, edicoes) => {
      const id = await idDe(await lancar({ ...viagem, paradas: inicio }))
      let etiqueta = (await chamar('GET', '/api/registros')).headers.get('etag')
      for (const lista of edicoes) {
        expect((await chamar('PUT', `/api/registros/${id}`, { registros: [{ ...viagem, paradas: lista }] })).status).toBe(200)
        const lida = await chamar('GET', '/api/registros')
        expect(lida.headers.get('etag')).not.toBe(etiqueta)
        etiqueta = lida.headers.get('etag')
        const linhas = (await lida.json()) as Array<Record<string, unknown>>
        const gravadas = linhas.filter((l) => l['tipo'] === 'abastecimento' && l['viagem_id'] === id)
          .sort((a, b) => Number(a['ordem']) - Number(b['ordem']))
        expect(gravadas.map((l) => [l['ordem'], l['litros'], l['vl_litro'], l['posto'], l['km']]))
          .toEqual(lista.map((p, i) => [i + 1, p.litros, p.vl_litro, p.posto, p.km]))
        const litros = linhas.find((l) => l['id'] === id)!['litros'] as number | null
        if (lista.length === 0) expect(litros).toBeNull()
        else expect(litros).toBeCloseTo(lista.reduce((s, p) => s + p.litros, 0), 2)
      }
      const repetida = await pedir('/api/registros', { headers: { cookie, 'if-none-match': etiqueta! } })
      expect(repetida.status).toBe(304)
    }), { numRuns: 10 })
  }, 60_000)
})

test('o ETag muda em toda escrita que a listagem mostra, inclusive por SQL direto', async () => {
  const id = await idDe(await lancar(quebra))
  const avulso = await idDe(await lancar(abastecimento))
  const etag = async () => (await chamar('GET', '/api/registros')).headers.get('etag')
  const escritas = [
    () => sql`update quebra set m2_quebrado = m2_quebrado where id = ${id}`,
    () => sql`update abastecimento_parada set litros = 11 where abastecimento_id = ${avulso}`,
    () => sql`update base set nome = nome where nome = 'Raposa'`,
    () => sql`update veiculo set placa = placa where placa = 'PTV0006'`,
    () => sql`update rota set nome = nome where nome = 'PINHEIRO'`,
    () => sql`update colaborador set nome = nome where nome = ${viagem.motorista}`,
    () => sql`delete from quebra where id = ${id}`,
  ]
  for (const escrever of escritas) {
    const antes = await etag()
    expect(await etag()).toBe(antes)
    await escrever()
    expect(await etag()).not.toBe(antes)
  }
})

// Previsao sem data inventava o dia e errava por 24 horas na viagem que vira a noite.
test('o atraso e a diferenca em minutos, e nulo sem data prevista', async () => {
  const minuto = fc.nat(1439)
  const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
  await fc.assert(fc.asyncProperty(fc.integer({ min: 11, max: 28 }), minuto, fc.option(fc.integer({ min: 10, max: 28 })), minuto, async (diaChegada, chegada, diaPrevisto, previsto) => {
    const data = (d: number) => `2031-03-${d}`
    const id = await idDe(await lancar({
      ...viagem, data_chegada: data(diaChegada), hora_chegada: hhmm(chegada),
      data_prevista: diaPrevisto === null ? null : data(diaPrevisto), hora_prevista: hhmm(previsto),
    }))
    const [linha] = await sql<{ atraso_min: number | null }[]>`select atraso_min from viagem where id = ${id}`
    expect(linha!.atraso_min).toBe(diaPrevisto === null ? null : (diaChegada - diaPrevisto) * 1440 + chegada - previsto)
  }), { numRuns: 25 })
}, 30_000)

test('limpar o dia apaga aquele dia daquela base e mais nada', async () => {
  await limpar()
  await fc.assert(fc.asyncProperty(fc.array(fc.integer({ min: 10, max: 13 }), { minLength: 1, maxLength: 6 }), async (dias) => {
    for (const d of dias) await idDe(await lancar({ ...quebra, data: `2031-04-${d}` }))
    await idDe(await lancar({ ...quebra, base: 'Imperatriz', data: '2031-04-10' }))
    const resposta = await chamar('DELETE', '/api/registros?base=Raposa&data=2031-04-10')
    expect(((await resposta.json()) as { apagados: number }).apagados).toBe(dias.filter((d) => d === 10).length)
    const [resta] = await sql<{ n: number }[]>`select count(*)::int as n from quebra where data between '2031-04-01' and '2031-04-30' and apagado_em is null`
    expect(resta!.n).toBe(dias.filter((d) => d !== 10).length + 1)
    await sql`delete from quebra where data between '2031-04-01' and '2031-04-30'`
  }), { numRuns: 6 })
}, 30_000)

test('mes fechado recusa lancamento, reaberto aceita, em qualquer sequencia', async () => {
  await fc.assert(fc.asyncProperty(fc.array(fc.constantFrom('fechar', 'reabrir', 'lancar'), { minLength: 1, maxLength: 8 }), async (passos) => {
    let fechamento: string | null = null
    for (const passo of passos) {
      if (passo === 'lancar') {
        expect((await lancar({ ...quebra, data: '2031-05-20' })).status).toBe(fechamento === null ? 201 : 403)
      } else if (passo === 'fechar') {
        const resposta = await chamar('POST', '/api/fechamentos', { base: 'Raposa', mes: '2031-05' })
        expect(resposta.status).toBe(fechamento === null ? 201 : 400)
        if (fechamento === null) fechamento = ((await resposta.json()) as { id: string }).id
      } else if (fechamento !== null) {
        expect((await chamar('DELETE', `/api/fechamentos/${fechamento}`)).status).toBe(204)
        fechamento = null
      }
    }
    if (fechamento !== null) await chamar('DELETE', `/api/fechamentos/${fechamento}`)
  }), { numRuns: 10 })
}, 30_000)

test('preventiva lancada so faz o km do item subir', async () => {
  const doItem = sql`veiculo_id = (select id from veiculo where placa = 'PTV0006') and tipo_preventivo_id = (select id from tipo_preventivo where nome = 'Lavagem')`
  const ler = async () => (await sql<{ ultimo_km: number | null }[]>`select ultimo_km from item_preventivo where ${doItem}`)[0]!.ultimo_km
  const original = await ler()
  try {
    await fc.assert(fc.asyncProperty(fc.array(fc.integer({ min: 1, max: 900_000 }), { minLength: 1, maxLength: 5 }), async (kms) => {
      await sql`update item_preventivo set ultimo_km = null where ${doItem}`
      for (const km_odometro of kms) await idDe(await lancar({ ...manutencao, tipo_manutencao: 'preventiva', servico: 'Lavagem', km_odometro }))
      expect(await ler()).toBe(Math.max(...kms))
    }), { numRuns: 6 })
  } finally {
    await sql`update item_preventivo set ultimo_km = ${original} where ${doItem}`
  }
}, 30_000)

describe('estoque de pneus', () => {
  const pneu = { base: 'Raposa', marca: '', tipoPneu: 'misto', recapagens: 0, placa: null, observacao: null }
  const motivo = { entrada: 'compra', saida: 'sucata', ajuste: 'inventario' } as const
  const mover = (medida: string, tipo: TipoDeMovimento, quantidade: number) =>
    chamar('POST', '/api/estoque-pneus/movimentos', { ...pneu, medida, tipo, quantidade, motivo: motivo[tipo] })
  const saldoDe = async (medida: string) =>
    (await sql<{ quantidade: number }[]>`select quantidade from estoque_pneu where medida = ${medida}`)[0]?.quantidade ?? 0
  let n = 0

  test('o saldo gravado segue o modelo, e a soma do historico fecha com ele', async () => {
    const passo = fc.tuple(fc.constantFrom<TipoDeMovimento>('entrada', 'saida', 'ajuste'), fc.nat(12))
    await fc.assert(fc.asyncProperty(fc.array(passo, { minLength: 1, maxLength: 8 }), async (passos) => {
      const medida = `ZZ-PROP ${n++}`
      let saldo = 0
      for (const [tipo, quantidade] of passos) {
        const esperado = novoSaldo(tipo, saldo, quantidade)
        expect((await mover(medida, tipo, quantidade)).status).toBe('saldo' in esperado ? 201 : 400)
        if ('saldo' in esperado) saldo = esperado.saldo
      }
      expect(await saldoDe(medida)).toBe(saldo)
      const [historico] = await sql<{ soma: number }[]>`
        select coalesce(sum(m.delta), 0)::int as soma from estoque_pneu_movimento m join estoque_pneu e on e.id = m.estoque_id where e.medida = ${medida}`
      expect(historico!.soma).toBe(saldo)
    }), { numRuns: 10 })
  }, 30_000)

  test('saidas ao mesmo tempo nunca passam do saldo', async () => {
    await fc.assert(fc.asyncProperty(fc.integer({ min: 1, max: 12 }), fc.array(fc.integer({ min: 1, max: 6 }), { minLength: 2, maxLength: 6 }), async (saldo, saidas) => {
      const medida = `ZZ-PROP ${n++}`
      expect((await mover(medida, 'entrada', saldo)).status).toBe(201)
      const respostas = await Promise.all(saidas.map((q) => mover(medida, 'saida', q)))
      const saiu = saidas.reduce((s, q, i) => s + (respostas[i]!.status === 201 ? q : 0), 0)
      expect(await saldoDe(medida)).toBe(saldo - saiu)
      expect(saiu).toBeLessThanOrEqual(saldo)
    }), { numRuns: 10 })
  }, 30_000)

  test('percorrer o historico em paginas de qualquer tamanho traz cada linha uma vez', async () => {
    const pagina = async (deslocamento: number, limite: number) =>
      (await (await chamar('GET', `/api/estoque-pneus/movimentos?deslocamento=${deslocamento}&limite=${limite}`)).json()) as { movimentos: Array<{ id: string }>; temMais: boolean }
    const [{ total } = { total: 0 }] = await sql<{ total: number }[]>`select count(*)::int as total from estoque_pneu_movimento`
    expect(total).toBeGreaterThan(20)
    for (const limite of [7, 50, 200]) {
      const ids: string[] = []
      for (let lida = await pagina(0, limite); ; lida = await pagina(ids.length, limite)) {
        ids.push(...lida.movimentos.map((m) => m.id))
        if (!lida.temMais) break
      }
      expect(ids).toHaveLength(total)
      expect(new Set(ids).size).toBe(total)
    }
  }, 30_000)
})

describe('usuarios', () => {
  test('so entra o par de papel e base fixa que o banco tambem aceita', async () => {
    const [raposa] = await sql<{ id: string }[]>`select id from base where nome = 'Raposa'`
    for (const papel of ['admin', 'gestor', 'operador'] as const) {
      for (const baseFixa of [null, 'Raposa']) {
        const login = `prop-${crypto.randomUUID()}`
        const email = `${login}@sql.local`
        const { status } = await chamar('POST', '/api/usuarios', { usuario: login, nome: 'P', papel, baseFixa, bases: baseFixa === null ? [] : [baseFixa], tipos: [] })
        const noBanco = await sql`insert into "user" (id, name, email, papel, base_id) values (${login}, 'P', ${email}, ${papel}, ${baseFixa === null ? null : raposa!.id})`
          .then(() => true, (e: { constraint_name?: string }) => {
            expect(e.constraint_name).toBe('user_papel_base_ck')
            return false
          })
        await sql`delete from "user" where id in (${login}, ${`usr_${login}`})`
        expect(status).toBe(noBanco ? 201 : 400)
      }
    }
  })

  test('N aceites do mesmo convite ao mesmo tempo tem um vencedor', async () => {
    const conta = { provedorSenha: PROVEDOR_SENHA, issuerSenha: ISSUER_SENHA }
    for (const n of [2, 5, 9]) {
      const { id } = await criarUsuario(db, { usuario: `prop-${crypto.randomUUID()}`, nome: 'P', papel: 'operador', baseFixa: 'Raposa', bases: ['Raposa'], tipos: [] })
      try {
        const { token } = await criarConvite(db, id)
        const aceites = await Promise.all(Array.from({ length: n }, (_, i) => aceitarConvite(db, token, `hash-${i}`, conta)))
        expect(aceites.filter((a) => a !== null)).toHaveLength(1)
      } finally {
        await sql`delete from "user" where id = ${id}`
      }
    }
  })
})

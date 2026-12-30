import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { cookieDaLivia, cookieDe, pedir, sql } from './ajuda.ts'

let livia = ''
let andreina = ''
const viagens: string[] = []
const abastecimentos: string[] = []
const manutencoes: string[] = []
const quebras: string[] = []

beforeAll(async () => {
  ;[livia, andreina] = await Promise.all([
    cookieDaLivia(),
    cookieDe('andreina', 'SENHA_ANDREINA'),
  ])
})

afterAll(async () => {
  if (viagens.length) await sql`delete from viagem where id = any(${sql.array(viagens)}::uuid[])`
  if (abastecimentos.length) await sql`delete from abastecimento where id = any(${sql.array(abastecimentos)}::uuid[])`
  if (manutencoes.length) await sql`delete from manutencao where id = any(${sql.array(manutencoes)}::uuid[])`
  if (quebras.length) await sql`delete from quebra where id = any(${sql.array(quebras)}::uuid[])`
})

const viagem = {
  tipo: 'viagem',
  base: 'Imperatriz',
  data_saida: '2026-09-01',
  hora_saida: '08:00',
  data_chegada: '2026-09-01',
  hora_prevista: '18:00',
  hora_chegada: '18:30',
  motorista: 'Nataniel Pereira Rocha',
  veiculo: 'DMG9D41',
  rota: 'PARAUAPEBAS',
  km_saida: 1000,
  km_chegada: 1200,
  valor_carga: 10000,
  combustivel: 500,
  diarias: 200,
  m2: 50,
  peso_kg: 1000,
  observacao: 'Prova da fase 2',
}

describe('registros operacionais no banco', () => {
  test('a Lívia grava e outra requisição lê a mesma viagem', async () => {
    const resposta = await pedir('/api/registros', {
      method: 'POST',
      headers: { cookie: livia, 'content-type': 'application/json' },
      body: JSON.stringify({ registros: [viagem] }),
    })
    expect(resposta.status).toBe(201)
    const [salva] = (await resposta.json()) as Array<{ id: string }>
    viagens.push(salva!.id)

    const lista = await pedir('/api/registros?base=Imperatriz', { headers: { cookie: livia } })
    expect(lista.status).toBe(200)
    expect((await lista.json()) as unknown[]).toContainEqual(expect.objectContaining({
      id: salva!.id,
      tipo: 'viagem',
      base: 'Imperatriz',
      veiculo: 'DMG9D41',
      km_rodados: 200,
    }))
  })

  test('Andreina não consegue lançar na base de Imperatriz', async () => {
    const resposta = await pedir('/api/registros', {
      method: 'POST',
      headers: { cookie: andreina, 'content-type': 'application/json' },
      body: JSON.stringify({ registros: [viagem] }),
    })
    expect(resposta.status).toBe(403)
  })

  test('grava abastecimento com três paradas, manutenção e quebra no mesmo banco', async () => {
    const registros = [
      ...[1, 2, 3].map((ordem) => ({
        tipo: 'abastecimento', base: 'Raposa', data: '2026-09-01', placa: 'PTV0006',
        motorista: 'Anderson Penha Dos Anjos',
        rota: 'PINHEIRO', litros: 50 + ordem, vl_litro: 6.1, km: 1000 + ordem * 100,
        posto: `Posto ${ordem}`, slot: ['Saída', 'Interior', 'Chegada'][ordem - 1], viagem_longa: true,
      })),
      {
        tipo: 'manutencao', base: 'Raposa', tipo_manutencao: 'preventiva',
        data_programada: '2026-08-31', data_entrada: '2026-09-01', hora_entrada: '08:00',
        data_saida: '2026-09-02', hora_saida: '09:00', placa: 'PTV0006',
        servico: 'Revisão da prova', valor: 1200, km_odometro: 30000, fornecedor: 'Oficina teste',
      },
      {
        tipo: 'quebra', base: 'Raposa', data: '2026-09-01', m2_expedido: 100,
        m2_quebrado: 0.5, observacao: 'Prova',
      },
    ]
    const resposta = await pedir('/api/registros', {
      method: 'POST', headers: { cookie: livia, 'content-type': 'application/json' },
      body: JSON.stringify({ registros }),
    })
    expect(resposta.status).toBe(201)
    const salvos = (await resposta.json()) as Array<{ id: string; tipo: string }>
    abastecimentos.push(salvos.find((item) => item.tipo === 'abastecimento')!.id)
    manutencoes.push(salvos.find((item) => item.tipo === 'manutencao')!.id)
    quebras.push(salvos.find((item) => item.tipo === 'quebra')!.id)

    const lista = (await (await pedir('/api/registros?base=Raposa', { headers: { cookie: livia } })).json()) as Array<Record<string, unknown>>
    const paradasDoGrupo = lista.filter((item) => item['abastecimento_id'] === abastecimentos[0])
    expect(paradasDoGrupo).toHaveLength(3)
    expect(paradasDoGrupo.every((l) => l['motorista'] === 'Anderson Penha Dos Anjos')).toBe(true)
    expect(lista).toContainEqual(expect.objectContaining({ tipo: 'manutencao', id: manutencoes[0] }))
    expect(lista).toContainEqual(expect.objectContaining({ tipo: 'quebra', id: quebras[0], pct_quebra: 0.5 }))
  })

  test('abastecimento sem motorista é 400', async () => {
    const resposta = await pedir('/api/registros', {
      method: 'POST',
      headers: { cookie: livia, 'content-type': 'application/json' },
      body: JSON.stringify({
        registros: [{
          tipo: 'abastecimento', base: 'Raposa', data: '2026-09-06', placa: 'PTV0006',
          rota: null, litros: 50, vl_litro: 6, km: 500, posto: 'Posto', slot: null, viagem_longa: false,
        }],
      }),
    })
    expect(resposta.status).toBe(400)
  })
})

describe('pontualidade da entrega atravessa dias', () => {
  const ler = async (base: string) =>
    (await (await pedir(`/api/registros?base=${encodeURIComponent(base)}`, { headers: { cookie: livia } })).json()) as Array<
      Record<string, unknown>
    >

  test('entrega planejada pra um dia e feita dois dias depois conta em minutos, nao so a hora', async () => {
    const resposta = await pedir('/api/registros', {
      method: 'POST',
      headers: { cookie: livia, 'content-type': 'application/json' },
      body: JSON.stringify({
        registros: [{
          ...viagem,
          data_saida: '2026-09-12',
          data_prevista: '2026-09-12',
          hora_prevista: '18:00',
          data_chegada: '2026-09-14',
          hora_chegada: '08:00',
        }],
      }),
    })
    expect(resposta.status).toBe(201)
    const [salva] = (await resposta.json()) as Array<{ id: string }>
    viagens.push(salva!.id)

    const lista = await ler('Imperatriz')
    // De 12/09 18:00 (previsto) a 14/09 08:00 (real): 38 horas = 2280 min.
    expect(lista).toContainEqual(expect.objectContaining({ id: salva!.id, atraso_min: 2280 }))
  })

  test('data prevista sem hora prevista é 400, porque não dá pra comparar instante com instante', async () => {
    const resposta = await pedir('/api/registros', {
      method: 'POST',
      headers: { cookie: livia, 'content-type': 'application/json' },
      body: JSON.stringify({
        registros: [{ ...viagem, data_saida: '2026-09-13', hora_prevista: null, data_prevista: '2026-09-13' }],
      }),
    })
    expect(resposta.status).toBe(400)
    const corpo = (await resposta.json()) as { erro: string }
    expect(corpo.erro).toMatch(/hora prevista/i)
  })
})

const DIA = '2026-09-03'
const OUTRO_DIA = '2026-09-04'

async function limpar(cookie: string, base: string, data: string, init: RequestInit = {}) {
  return await pedir(`/api/registros?base=${encodeURIComponent(base)}&data=${data}`, {
    method: 'DELETE',
    headers: { cookie },
    ...init,
  })
}

const guardas = { viagem: viagens, abastecimento: abastecimentos, manutencao: manutencoes, quebra: quebras }

/** Lança e já anota os ids, para o `afterAll` levar tudo embora. */
async function lancar(cookie: string, registros: unknown[]) {
  const resposta = await pedir('/api/registros', {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ registros }),
  })
  expect(resposta.status).toBe(201)
  const salvos = (await resposta.json()) as Array<{ id: string; tipo: keyof typeof guardas }>
  for (const salvo of salvos) guardas[salvo.tipo].push(salvo.id)
  return salvos
}

const quebraEm = (base: string, data: string) => ({
  tipo: 'quebra', base, data, m2_expedido: 80, m2_quebrado: 1, observacao: 'do dia',
})

/** Duas linhas em Imperatriz no mesmo dia, e os ids para a limpeza do arquivo. */
async function lancarODia(cookie: string) {
  const salvos = await lancar(cookie, [
    { ...viagem, data_saida: DIA, data_chegada: DIA },
    quebraEm('Imperatriz', DIA),
  ])
  return {
    idViagem: salvos.find((item) => item.tipo === 'viagem')!.id,
    idQuebra: salvos.find((item) => item.tipo === 'quebra')!.id,
  }
}

async function apagadoEmDe(tabela: 'viagem' | 'quebra', id: string) {
  const [linha] = await sql<Array<{ apagado_em: Date | null }>>`
    select apagado_em from ${sql(tabela)} where id = ${id}::uuid`
  expect(linha).toBeDefined()
  return linha!.apagado_em
}

describe('apagar os registros do dia', () => {
  test('a Lívia limpa o dia da base e as linhas somem da leitura', async () => {
    // O dia começa vazio: outra execução pode ter deixado lançamento nesta data,
    // e sem isso a contagem exata não seria dela.
    await limpar(livia, 'Imperatriz', DIA)
    const { idViagem, idQuebra } = await lancarODia(livia)

    const resposta = await limpar(livia, 'Imperatriz', DIA)
    expect(resposta.status).toBe(200)
    expect(await resposta.json()).toEqual({
      apagados: 2,
      por_tipo: { viagem: 1, abastecimento: 0, manutencao: 0, quebra: 1 },
    })

    const lista = (await (await pedir('/api/registros?base=Imperatriz', { headers: { cookie: livia } })).json()) as Array<{ id: string }>
    expect(lista.map((item) => item.id)).not.toContain(idViagem)
    expect(lista.map((item) => item.id)).not.toContain(idQuebra)
  })

  test('o dia apagado continua no banco, com apagado_em e quem apagou', async () => {
    const [linha] = await sql<Array<{ apagado_em: Date | null; atualizado_por: string | null }>>`
      select apagado_em, atualizado_por from viagem where id = ${viagens.at(-1)!}::uuid`
    expect(linha).toBeDefined()
    expect(linha!.apagado_em).not.toBeNull()
    expect(linha!.atualizado_por).toBe('usr_livia')
  })

  test('a base e a data também chegam pelo corpo', async () => {
    const { idViagem } = await lancarODia(livia)
    const resposta = await pedir('/api/registros', {
      method: 'DELETE',
      headers: { cookie: livia, 'content-type': 'application/json' },
      body: JSON.stringify({ base: 'Imperatriz', data: DIA }),
    })
    expect(resposta.status).toBe(200)
    expect((await resposta.json()) as { apagados: number }).toMatchObject({ apagados: 2 })
    const [linha] = await sql<Array<{ apagado_em: Date | null }>>`
      select apagado_em from viagem where id = ${idViagem}::uuid`
    expect(linha!.apagado_em).not.toBeNull()
  })

  test('sem base ou sem data é 400, e nada é apagado', async () => {
    const { idViagem } = await lancarODia(livia)
    expect((await pedir('/api/registros', { method: 'DELETE', headers: { cookie: livia } })).status).toBe(400)
    expect((await limpar(livia, 'Imperatriz', 'hoje')).status).toBe(400)
    const [linha] = await sql<Array<{ apagado_em: Date | null }>>`
      select apagado_em from viagem where id = ${idViagem}::uuid`
    expect(linha!.apagado_em).toBeNull()
  })

  test('Andreina não limpa o dia de Imperatriz, e o dia continua lá', async () => {
    const idViagem = viagens.at(-1)!
    const resposta = await limpar(andreina, 'Imperatriz', DIA)
    expect(resposta.status).toBe(403)
    const [linha] = await sql<Array<{ apagado_em: Date | null }>>`
      select apagado_em from viagem where id = ${idViagem}::uuid`
    expect(linha!.apagado_em).toBeNull()

    // E a Lívia, que pode, apaga o mesmo dia: o 403 foi da base, não do estado.
    expect((await limpar(livia, 'Imperatriz', DIA)).status).toBe(200)
  })

  test('a limpeza alcança só a base e o dia pedidos', async () => {
    const { idViagem, idQuebra } = await lancarODia(livia)
    const [vizinhaDeDia] = await lancar(livia, [{ ...viagem, data_saida: OUTRO_DIA, data_chegada: OUTRO_DIA }])
    const [vizinhaDeBase] = await lancar(livia, [quebraEm('Raposa', DIA)])

    const resposta = await limpar(livia, 'Imperatriz', DIA)
    expect(resposta.status).toBe(200)
    expect(await resposta.json()).toEqual({
      apagados: 2,
      por_tipo: { viagem: 1, abastecimento: 0, manutencao: 0, quebra: 1 },
    })

    expect(await apagadoEmDe('viagem', idViagem)).not.toBeNull()
    expect(await apagadoEmDe('quebra', idQuebra)).not.toBeNull()
    expect(await apagadoEmDe('viagem', vizinhaDeDia!.id)).toBeNull()
    expect(await apagadoEmDe('quebra', vizinhaDeBase!.id)).toBeNull()
  })
})

/**
 * Regra do banco violada é entrada inválida, e entrada inválida é 400 com
 * mensagem. Antes disto, o CHECK do Postgres subia cru e a tela recebia
 * `Internal Server Error` em texto puro, sem dizer o que corrigir.
 *
 * O cadastro da Raposa é o que existe na base: sem motorista, veículo e rota
 * de verdade a rota recusaria antes com "cadastro inexistente", e o teste
 * passaria pelo motivo errado.
 */
const viagemRaposa = {
  ...viagem,
  base: 'Raposa',
  motorista: 'Anderson Penha Dos Anjos',
  veiculo: 'PTV0006',
  rota: 'PINHEIRO',
}

async function recusa(registros: unknown[]) {
  const resposta = await pedir('/api/registros', {
    method: 'POST',
    headers: { cookie: livia, 'content-type': 'application/json' },
    body: JSON.stringify({ registros }),
  })
  const corpo = (await resposta.json().catch(() => null)) as { erro?: string } | null
  return { status: resposta.status, erro: corpo?.erro ?? '' }
}

describe('regra do banco violada vira 400 com mensagem', () => {
  test('viagem_custo_ck: combustível e diárias zerados', async () => {
    const { status, erro } = await recusa([{ ...viagemRaposa, combustivel: 0, diarias: 0 }])
    expect(status).toBe(400)
    expect(erro).toMatch(/combustível.*diárias/i)
    expect(erro).toMatch(/maior que zero/i)
  })

  test('viagem_chegada_ordem_ck: chegada antes da saída, no dia e na hora', async () => {
    const diaAnterior = await recusa([
      { ...viagemRaposa, data_saida: '2026-09-02', data_chegada: '2026-09-01' },
    ])
    expect(diaAnterior.status).toBe(400)
    expect(diaAnterior.erro).toMatch(/chegada não pode ser anterior à saída/i)

    const horaAnterior = await recusa([
      { ...viagemRaposa, hora_saida: '18:00', hora_chegada: '08:00' },
    ])
    expect(horaAnterior.status).toBe(400)
    expect(horaAnterior.erro).toMatch(/chegada não pode ser anterior à saída/i)
  })

  test('abastecimento_parada_ordem_ck: quatro paradas na mesma viagem longa', async () => {
    const { status, erro } = await recusa(
      [1, 2, 3, 4].map((ordem) => ({
        tipo: 'abastecimento', base: 'Raposa', data: '2026-09-05', placa: 'PTV0006',
        motorista: 'Anderson Penha Dos Anjos',
        rota: 'PINHEIRO', litros: 50 + ordem, vl_litro: 6.1, km: 1000 + ordem * 100,
        posto: `Posto ${ordem}`, slot: null, viagem_longa: true,
      })),
    )
    expect(status).toBe(400)
    expect(erro).toMatch(/no máximo 3 paradas/i)
  })

  /**
   * A rede embaixo do espelhamento. `viagem_janela_ck` não está espelhado no zod
   * — é o caminho que ninguém previu —, e mesmo assim a resposta é 400, com o
   * nome da regra que recusou.
   */
  test('CHECK não espelhado também vira 400, citando a regra', async () => {
    const { status, erro } = await recusa([
      { ...viagemRaposa, data_saida: '1999-08-01', data_chegada: '1999-08-01' },
    ])
    expect(status).toBe(400)
    expect(erro).toMatch(/o banco recusou o lançamento/i)
    expect(erro).toContain('viagem_janela_ck')
  })

  test('a viagem legítima da mesma base continua entrando', async () => {
    const [salva] = await lancar(livia, [{ ...viagemRaposa, data_saida: '2026-09-06', data_chegada: '2026-09-06' }])
    expect(salva!.tipo).toBe('viagem')
  })
})

/**
 * Forma de data não é data. `^\d{4}-\d{2}-\d{2}$` casa `2026-02-31` e
 * `2026-99-99`, e `hora_saida` nem forma tinha: era `z.string().trim().nullable()`
 * alimentando coluna `time`, então texto arbitrário chegava ao Postgres.
 *
 * O Postgres recusa isso com 22008, que não é 23514 e por isso passava por fora
 * da rede de `checkViolado`: o cliente recebia 500 por ter digitado um dia que
 * não existe. Agora quem recusa é o zod, com `ehDataValida`/`ehHoraValida` de
 * `@ind/core`, e a resposta é 400 com o que corrigir.
 */
const manutencaoRaposa = {
  tipo: 'manutencao', base: 'Raposa', tipo_manutencao: 'preventiva',
  data_programada: null, data_entrada: '2026-09-07', hora_entrada: '08:00',
  data_saida: null, hora_saida: null, placa: 'PTV0006',
  servico: 'Prova de data inválida', valor: 100, km_odometro: 30000, fornecedor: 'Oficina teste',
}

describe('data e hora que não existem no calendário viram 400', () => {
  test('30 de fevereiro na saída da viagem', async () => {
    const { status, erro } = await recusa([
      { ...viagemRaposa, data_saida: '2026-02-31', data_chegada: '2026-02-31' },
    ])
    expect(status).toBe(400)
    expect(erro).toMatch(/data inválida/i)
  })

  test('mês 99 na saída da viagem', async () => {
    const { status, erro } = await recusa([{ ...viagemRaposa, data_saida: '2026-99-99' }])
    expect(status).toBe(400)
    expect(erro).toMatch(/data inválida/i)
  })

  test('29 de fevereiro só passa em ano bissexto', async () => {
    expect((await recusa([{ ...viagemRaposa, data_saida: '2026-02-29' }])).status).toBe(400)
    // 2028 é bissexto: aqui a recusa, se vier, é de outra regra que não a data.
    expect((await recusa([{ ...viagemRaposa, data_saida: '2028-02-29' }])).erro).not.toMatch(
      /data inválida/i,
    )
  })

  test('hora que não existe no relógio', async () => {
    const { status, erro } = await recusa([{ ...viagemRaposa, hora_saida: '99:99' }])
    expect(status).toBe(400)
    expect(erro).toMatch(/hora inválida/i)
  })

  test('texto arbitrário em data_programada da manutenção', async () => {
    const { status, erro } = await recusa([{ ...manutencaoRaposa, data_programada: 'banana' }])
    expect(status).toBe(400)
    expect(erro).toMatch(/data inválida/i)
  })

  test('texto arbitrário em hora_entrada da manutenção', async () => {
    const { status, erro } = await recusa([{ ...manutencaoRaposa, hora_entrada: 'meio-dia' }])
    expect(status).toBe(400)
    expect(erro).toMatch(/hora inválida/i)
  })

  test('data inexistente na quebra e no abastecimento', async () => {
    expect(
      (await recusa([
        { tipo: 'quebra', base: 'Raposa', data: '2026-04-31', m2_expedido: 10, m2_quebrado: 1, observacao: '' },
      ])).status,
    ).toBe(400)
    expect(
      (await recusa([{
        tipo: 'abastecimento', base: 'Raposa', data: '2026-13-01', placa: 'PTV0006',
        motorista: 'Anderson Penha Dos Anjos',
        rota: null, litros: 10, vl_litro: 6, km: 100, posto: 'Posto', slot: null, viagem_longa: false,
      }])).status,
    ).toBe(400)
  })

  test('o campo vazio continua virando nulo, e não erro', async () => {
    // `''` é o campo em branco da tela, e vira nulo, que é o que a coluna
    // aceita. Apertar a data não pode custar isso.
    const [salva] = await lancar(livia, [
      { ...manutencaoRaposa, data_programada: '', hora_saida: '', data_entrada: '2026-09-08' },
    ])
    expect(salva!.tipo).toBe('manutencao')
    const [linha] = await sql<Array<{ data_programada: string | null; hora_saida: string | null }>>`
      select data_programada, hora_saida from manutencao where id = ${salva!.id}::uuid`
    expect(linha!.data_programada).toBeNull()
    expect(linha!.hora_saida).toBeNull()
  })

  test('nada disso encostou no banco', async () => {
    const [linha] = await sql<Array<{ n: number }>>`
      select count(*)::int as n from manutencao where servico = 'Prova de data inválida'
        and data_programada is not null`
    expect(linha!.n).toBe(0)
  })

  test('"Limpar hoje" com data inexistente é 400, e não apaga nada', async () => {
    const resposta = await limpar(livia, 'Imperatriz', '2026-02-31')
    expect(resposta.status).toBe(400)
    expect(((await resposta.json()) as { erro: string }).erro).toMatch(/data inválida/i)
  })
})

describe('editar um lançamento já gravado', () => {
  const editar = (cookie: string, id: string, registros: unknown[]) =>
    pedir(`/api/registros/${id}`, {
      method: 'PUT',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ registros }),
    })

  const ler = async (cookie: string, base: string) =>
    (await (await pedir(`/api/registros?base=${encodeURIComponent(base)}`, { headers: { cookie } })).json()) as Array<
      Record<string, unknown>
    >

  test('a viagem editada muda no banco e na leitura, sem criar outra linha', async () => {
    const [salva] = await lancar(livia, [{ ...viagem, data_saida: '2026-09-10', data_chegada: '2026-09-10' }])
    const antes = (await ler(livia, 'Imperatriz')).filter((r) => r['tipo'] === 'viagem').length

    const resposta = await editar(livia, salva!.id, [{
      ...viagem,
      data_saida: '2026-09-10',
      data_chegada: '2026-09-10',
      valor_carga: 12500.5,
      combustivel: 1500,
      observacao: 'corrigida',
    }])
    expect(resposta.status).toBe(200)

    const lista = await ler(livia, 'Imperatriz')
    expect(lista.filter((r) => r['tipo'] === 'viagem')).toHaveLength(antes)
    expect(lista).toContainEqual(expect.objectContaining({
      id: salva!.id,
      valor_carga: 12500.5,
      combustivel: 1500,
      custo_viagem: 1700,
      observacao: 'corrigida',
    }))
    const [linha] = await sql<Array<{ atualizado_por: string }>>`
      select atualizado_por from viagem where id = ${salva!.id}::uuid`
    expect(linha!.atualizado_por).toBe('usr_livia')
  })

  test('o abastecimento editado troca as paradas pelas que a tela mandou', async () => {
    const parada = (ordem: number, litros: number) => ({
      tipo: 'abastecimento', base: 'Raposa', data: '2026-09-11', placa: 'PTV0006', rota: 'PINHEIRO',
      motorista: 'Anderson Penha Dos Anjos',
      litros, vl_litro: 6.1, km: 2000 + ordem * 100, posto: `Posto ${ordem}`,
      slot: ['Saída', 'Interior', 'Chegada'][ordem - 1], viagem_longa: true,
    })
    const [salvo] = await lancar(livia, [parada(1, 40), parada(2, 41), parada(3, 42)])

    const resposta = await editar(livia, salvo!.id, [parada(1, 55), parada(2, 56)])
    expect(resposta.status).toBe(200)

    const paradas = (await ler(livia, 'Raposa')).filter((r) => r['abastecimento_id'] === salvo!.id)
    expect(paradas.map((p) => p['litros']).sort()).toEqual([55, 56])
  })

  test('manutenção e quebra editadas também mudam', async () => {
    const [m, q] = await lancar(livia, [
      {
        tipo: 'manutencao', base: 'Raposa', tipo_manutencao: 'corretiva', data_programada: null,
        data_entrada: '2026-09-12', hora_entrada: null, data_saida: null, hora_saida: null,
        placa: 'PTV0006', servico: 'Freio', valor: 300, km_odometro: null, fornecedor: 'Oficina',
      },
      quebraEm('Raposa', '2026-09-12'),
    ])
    expect((await editar(livia, m!.id, [{
      tipo: 'manutencao', base: 'Raposa', tipo_manutencao: 'corretiva', data_programada: null,
      data_entrada: '2026-09-12', hora_entrada: null, data_saida: null, hora_saida: null,
      placa: 'PTV0006', servico: 'Freio e pastilha', valor: 1300.75, km_odometro: null, fornecedor: 'Oficina',
    }])).status).toBe(200)
    expect((await editar(livia, q!.id, [{ ...quebraEm('Raposa', '2026-09-12'), m2_quebrado: 4 }])).status).toBe(200)

    const lista = await ler(livia, 'Raposa')
    expect(lista).toContainEqual(expect.objectContaining({ id: m!.id, servico: 'Freio e pastilha', valor: 1300.75 }))
    expect(lista).toContainEqual(expect.objectContaining({ id: q!.id, m2_quebrado: 4, pct_quebra: 5 }))
  })

  test('quem não tem a base do registro leva 403, e o registro fica como estava', async () => {
    const [salva] = await lancar(livia, [{ ...viagem, data_saida: '2026-09-13', data_chegada: '2026-09-13' }])
    const resposta = await editar(andreina, salva!.id, [{ ...viagem, data_saida: '2026-09-13', data_chegada: '2026-09-13', observacao: 'invasao' }])
    expect(resposta.status).toBe(403)
    const [linha] = await sql<Array<{ observacao: string }>>`select observacao from viagem where id = ${salva!.id}::uuid`
    expect(linha!.observacao).toBe('Prova da fase 2')
  })

  test('id inexistente e id de registro apagado são 404', async () => {
    expect((await editar(livia, crypto.randomUUID(), [quebraEm('Raposa', '2026-09-14')])).status).toBe(404)
    const [apagada] = await lancar(livia, [quebraEm('Raposa', '2026-09-15')])
    expect((await limpar(livia, 'Raposa', '2026-09-15')).status).toBe(200)
    expect((await editar(livia, apagada!.id, [quebraEm('Raposa', '2026-09-15')])).status).toBe(404)
  })

  test('corpo com tipos misturados ou id que não é uuid é 400', async () => {
    const [salva] = await lancar(livia, [quebraEm('Raposa', '2026-09-16')])
    expect((await editar(livia, salva!.id, [quebraEm('Raposa', '2026-09-16'), { ...viagem }])).status).toBe(400)
    expect((await editar(livia, 'nao-e-uuid', [quebraEm('Raposa', '2026-09-16')])).status).toBe(400)
  })

  test('regra do banco violada na edição é 400, e o registro não muda', async () => {
    const [salva] = await lancar(livia, [{ ...viagem, data_saida: '2026-09-17', data_chegada: '2026-09-17' }])
    const resposta = await editar(livia, salva!.id, [{
      ...viagem, data_saida: '2026-09-17', data_chegada: '2026-09-17', combustivel: 0, diarias: 0,
    }])
    expect(resposta.status).toBe(400)
    const [linha] = await sql<Array<{ combustivel: string }>>`select combustivel from viagem where id = ${salva!.id}::uuid`
    expect(Number(linha!.combustivel)).toBe(500)
  })
})

describe('abastecimento embutido no lançamento de viagem', () => {
  const editar = (cookie: string, id: string, registros: unknown[]) =>
    pedir(`/api/registros/${id}`, {
      method: 'PUT',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ registros }),
    })

  const apagar = (cookie: string, tipo: string, id: string) =>
    pedir(`/api/registros/${tipo}/${id}`, { method: 'DELETE', headers: { cookie } })

  const ler = async (cookie: string, base: string) =>
    (await (await pedir(`/api/registros?base=${encodeURIComponent(base)}`, { headers: { cookie } })).json()) as Array<
      Record<string, unknown>
    >

  test('litros e valor por litro gravam um abastecimento vinculado, e a viagem traz os dois de volta', async () => {
    const [salva] = await lancar(livia, [{
      ...viagem, data_saida: '2026-09-23', data_chegada: '2026-09-23', litros: 200, vl_litro: 6.1,
      posto: 'Posto da prova',
    }])

    const lista = await ler(livia, 'Imperatriz')
    expect(lista).toContainEqual(expect.objectContaining({ id: salva!.id, tipo: 'viagem', litros: 200, vl_litro: 6.1 }))
    const vinculado = lista.find((r) => r['tipo'] === 'abastecimento' && r['viagem_id'] === salva!.id)
    expect(vinculado).toMatchObject({ litros: 200, vl_litro: 6.1, posto: 'Posto da prova', placa: 'DMG9D41' })
  })

  test('litros sem valor por litro é 400, e nada é gravado', async () => {
    const resposta = await pedir('/api/registros', {
      method: 'POST',
      headers: { cookie: livia, 'content-type': 'application/json' },
      body: JSON.stringify({
        registros: [{ ...viagem, data_saida: '2026-09-24', data_chegada: '2026-09-24', litros: 200 }],
      }),
    })
    expect(resposta.status).toBe(400)
    const [linha] = await sql<Array<{ n: number }>>`
      select count(*)::int as n from viagem where data_saida = '2026-09-24' and observacao = 'Prova da fase 2'`
    expect(linha!.n).toBe(0)
  })

  test('editar a viagem tirando os litros apaga o abastecimento vinculado', async () => {
    const [salva] = await lancar(livia, [{
      ...viagem, data_saida: '2026-09-25', data_chegada: '2026-09-25', litros: 150, vl_litro: 6,
    }])
    expect((await ler(livia, 'Imperatriz')).some((r) => r['tipo'] === 'abastecimento' && r['viagem_id'] === salva!.id))
      .toBe(true)

    const resposta = await editar(livia, salva!.id, [{
      ...viagem, data_saida: '2026-09-25', data_chegada: '2026-09-25', litros: null, vl_litro: null,
    }])
    expect(resposta.status).toBe(200)

    const lista = await ler(livia, 'Imperatriz')
    expect(lista.some((r) => r['tipo'] === 'abastecimento' && r['viagem_id'] === salva!.id)).toBe(false)
    expect(lista).toContainEqual(expect.objectContaining({ id: salva!.id, tipo: 'viagem', litros: null }))
  })

  test('editar a viagem acrescentando litros que não existiam cria o abastecimento', async () => {
    const [salva] = await lancar(livia, [{ ...viagem, data_saida: '2026-09-26', data_chegada: '2026-09-26' }])
    expect((await ler(livia, 'Imperatriz')).some((r) => r['tipo'] === 'abastecimento' && r['viagem_id'] === salva!.id))
      .toBe(false)

    const resposta = await editar(livia, salva!.id, [{
      ...viagem, data_saida: '2026-09-26', data_chegada: '2026-09-26', litros: 180, vl_litro: 6.2,
    }])
    expect(resposta.status).toBe(200)

    const lista = await ler(livia, 'Imperatriz')
    expect(lista).toContainEqual(expect.objectContaining({ id: salva!.id, tipo: 'viagem', litros: 180, vl_litro: 6.2 }))
    expect(lista.some((r) => r['tipo'] === 'abastecimento' && r['viagem_id'] === salva!.id)).toBe(true)
  })

  test('tirar o abastecimento da viagem e pôr de novo reaproveita a linha, sem 500 de chave duplicada', async () => {
    const dia = '2026-10-02'
    const [salva] = await lancar(livia, [{
      ...viagem, data_saida: dia, data_chegada: dia,
      paradas: [{ litros: 100, vl_litro: 6, posto: 'Posto 1', km: 1100 }],
    }])

    // 1) a edição tira o abastecimento (a linha fica apagada, mas continua amarrada à viagem)
    const tirou = await editar(livia, salva!.id, [{ ...viagem, data_saida: dia, data_chegada: dia }])
    expect(tirou.status).toBe(200)
    expect((await ler(livia, 'Imperatriz')).some((r) => r['tipo'] === 'abastecimento' && r['viagem_id'] === salva!.id))
      .toBe(false)

    // 2) a edição põe abastecimento de novo: antes estourava `abastecimento_viagem_uk` com 500
    const pos = await editar(livia, salva!.id, [{
      ...viagem, data_saida: dia, data_chegada: dia,
      paradas: [{ litros: 80, vl_litro: 7, posto: 'Posto 2', km: 1150 }],
    }])
    expect(pos.status).toBe(200)

    const lista = await ler(livia, 'Imperatriz')
    const vinculados = lista.filter((r) => r['tipo'] === 'abastecimento' && r['viagem_id'] === salva!.id)
    expect(vinculados).toHaveLength(1)
    expect(vinculados[0]).toMatchObject({ posto: 'Posto 2', litros: 80, km: 1150 })
    const [linhas] = await sql<Array<{ n: number }>>`
      select count(*)::int as n from abastecimento where viagem_id = ${salva!.id}::uuid`
    expect(linhas!.n).toBe(1)
  })

  test('apagar o abastecimento pelo histórico e acrescentar de novo na viagem também funciona', async () => {
    const dia = '2026-10-03'
    const [salva] = await lancar(livia, [{
      ...viagem, data_saida: dia, data_chegada: dia,
      paradas: [{ litros: 50, vl_litro: 6, posto: 'Posto A', km: 1100 }],
    }])
    const vinculado = (await ler(livia, 'Imperatriz'))
      .find((r) => r['tipo'] === 'abastecimento' && r['viagem_id'] === salva!.id)
    expect((await apagar(livia, 'abastecimento', String(vinculado!['abastecimento_id']))).status).toBe(204)

    const de_novo = await editar(livia, salva!.id, [{
      ...viagem, data_saida: dia, data_chegada: dia,
      paradas: [{ litros: 60, vl_litro: 6, posto: 'Posto B', km: 1120 }],
    }])
    expect(de_novo.status).toBe(200)
    expect((await ler(livia, 'Imperatriz')).some((r) =>
      r['tipo'] === 'abastecimento' && r['viagem_id'] === salva!.id && r['posto'] === 'Posto B')).toBe(true)
  })

  test('apagar a viagem apaga o abastecimento vinculado junto', async () => {
    const [salva] = await lancar(livia, [{
      ...viagem, data_saida: '2026-09-27', data_chegada: '2026-09-27', litros: 100, vl_litro: 6,
    }])
    const vinculado = (await ler(livia, 'Imperatriz'))
      .find((r) => r['tipo'] === 'abastecimento' && r['viagem_id'] === salva!.id)
    expect(vinculado).toBeDefined()

    const resposta = await apagar(livia, 'viagem', salva!.id)
    expect(resposta.status).toBe(204)

    const lista = await ler(livia, 'Imperatriz')
    expect(lista.some((r) => r['id'] === salva!.id)).toBe(false)
    expect(lista.some((r) => r['id'] === vinculado!['id'])).toBe(false)
    const [linha] = await sql<Array<{ apagado_em: Date | null }>>`
      select apagado_em from abastecimento where id = ${String(vinculado!['abastecimento_id'])}::uuid`
    expect(linha!.apagado_em).not.toBeNull()
  })

  test('dois postos na mesma viagem gravam duas paradas e a viagem traz o total de litros e o valor médio', async () => {
    const [salva] = await lancar(livia, [{
      ...viagem, data_saida: '2026-09-28', data_chegada: '2026-09-28', combustivel: 1260,
      paradas: [
        { litros: 100, vl_litro: 6, posto: 'Posto A', km: 50400 },
        { litros: 100, vl_litro: 6.6, posto: 'Posto B', km: 50900 },
      ],
    }])

    const lista = await ler(livia, 'Imperatriz')
    // 100 x 6 + 100 x 6,6 = 1260 em 200 litros: valor médio 6,3.
    expect(lista).toContainEqual(expect.objectContaining({ id: salva!.id, tipo: 'viagem', litros: 200, vl_litro: 6.3 }))
    const paradas = lista
      .filter((r) => r['tipo'] === 'abastecimento' && r['viagem_id'] === salva!.id)
      .sort((a, b) => Number(a['ordem']) - Number(b['ordem']))
    expect(paradas.map((p) => p['posto'])).toEqual(['Posto A', 'Posto B'])
    expect(paradas.map((p) => p['vl_litro'])).toEqual([6, 6.6])
    // O hodômetro de cada abastecimento fica com o próprio abastecimento.
    expect(paradas.map((p) => p['km'])).toEqual([50400, 50900])
  })

  test('editar de dois postos para um troca as paradas, sem deixar a segunda para trás', async () => {
    const [salva] = await lancar(livia, [{
      ...viagem, data_saida: '2026-09-29', data_chegada: '2026-09-29',
      paradas: [
        { litros: 80, vl_litro: 6, posto: 'Posto A' },
        { litros: 70, vl_litro: 6.2, posto: 'Posto B' },
      ],
    }])

    const resposta = await editar(livia, salva!.id, [{
      ...viagem, data_saida: '2026-09-29', data_chegada: '2026-09-29',
      paradas: [{ litros: 90, vl_litro: 6.1, posto: 'Posto C' }],
    }])
    expect(resposta.status).toBe(200)

    const lista = await ler(livia, 'Imperatriz')
    const paradas = lista.filter((r) => r['tipo'] === 'abastecimento' && r['viagem_id'] === salva!.id)
    expect(paradas).toHaveLength(1)
    expect(paradas[0]).toMatchObject({ posto: 'Posto C', litros: 90, vl_litro: 6.1 })
    expect(lista).toContainEqual(expect.objectContaining({ id: salva!.id, tipo: 'viagem', litros: 90 }))
  })

  test('mais de 3 abastecimentos na mesma viagem é 400, e nada é gravado', async () => {
    const parada = (n: number) => ({ litros: 10 + n, vl_litro: 6, posto: `Posto ${n}` })
    const resposta = await pedir('/api/registros', {
      method: 'POST',
      headers: { cookie: livia, 'content-type': 'application/json' },
      body: JSON.stringify({
        registros: [{
          ...viagem, data_saida: '2026-09-30', data_chegada: '2026-09-30',
          paradas: [parada(1), parada(2), parada(3), parada(4)],
        }],
      }),
    })
    expect(resposta.status).toBe(400)
    const [linha] = await sql<Array<{ n: number }>>`
      select count(*)::int as n from viagem where data_saida = '2026-09-30' and observacao = 'Prova da fase 2'`
    expect(linha!.n).toBe(0)
  })
})

describe('apagar um lançamento só', () => {
  const apagar = (cookie: string, tipo: string, id: string) =>
    pedir(`/api/registros/${tipo}/${id}`, { method: 'DELETE', headers: { cookie } })

  const ler = async (cookie: string, base: string) =>
    (await (await pedir(`/api/registros?base=${encodeURIComponent(base)}`, { headers: { cookie } })).json()) as Array<
      Record<string, unknown>
    >

  test('some da leitura, mas continua no banco com apagado_em', async () => {
    const [salva] = await lancar(livia, [quebraEm('Raposa', '2026-09-18')])
    const antes = await ler(livia, 'Raposa')
    expect(antes.map((r) => r['id'])).toContain(salva!.id)

    const resposta = await apagar(livia, 'quebra', salva!.id)
    expect(resposta.status).toBe(204)

    const depois = await ler(livia, 'Raposa')
    expect(depois.map((r) => r['id'])).not.toContain(salva!.id)
    const [linha] = await sql<Array<{ apagado_em: Date | null }>>`select apagado_em from quebra where id = ${salva!.id}::uuid`
    expect(linha!.apagado_em).not.toBeNull()
  })

  test('o abastecimento apagado leva o grupo de paradas inteiro junto', async () => {
    const parada = (ordem: number) => ({
      tipo: 'abastecimento', base: 'Raposa', data: '2026-09-19', placa: 'PTV0006', rota: 'PINHEIRO',
      motorista: 'Anderson Penha Dos Anjos',
      litros: 40 + ordem, vl_litro: 6.1, km: 3000 + ordem * 100, posto: `Posto ${ordem}`,
      slot: ['Saída', 'Interior', 'Chegada'][ordem - 1], viagem_longa: true,
    })
    const [salvo] = await lancar(livia, [parada(1), parada(2), parada(3)])

    const resposta = await apagar(livia, 'abastecimento', salvo!.id)
    expect(resposta.status).toBe(204)

    const lista = await ler(livia, 'Raposa')
    expect(lista.filter((r) => r['abastecimento_id'] === salvo!.id)).toHaveLength(0)
  })

  test('quem não tem a base do registro leva 403, e o registro continua', async () => {
    const [salva] = await lancar(livia, [{ ...viagem, data_saida: '2026-09-20', data_chegada: '2026-09-20' }])
    const resposta = await apagar(andreina, 'viagem', salva!.id)
    expect(resposta.status).toBe(403)
    const [linha] = await sql<Array<{ apagado_em: Date | null }>>`select apagado_em from viagem where id = ${salva!.id}::uuid`
    expect(linha!.apagado_em).toBeNull()
  })

  test('id inexistente ou já apagado é 404', async () => {
    expect((await apagar(livia, 'quebra', crypto.randomUUID())).status).toBe(404)
    const [salva] = await lancar(livia, [quebraEm('Raposa', '2026-09-21')])
    expect((await apagar(livia, 'quebra', salva!.id)).status).toBe(204)
    expect((await apagar(livia, 'quebra', salva!.id)).status).toBe(404)
  })

  test('tipo ou id fora do formato é 400', async () => {
    const [salva] = await lancar(livia, [quebraEm('Raposa', '2026-09-22')])
    expect((await apagar(livia, 'nao-e-tipo', salva!.id)).status).toBe(400)
    expect((await apagar(livia, 'quebra', 'nao-e-uuid')).status).toBe(400)
  })
})

describe('fechamento mensal', () => {
  const fecharMesId: string[] = []

  afterAll(async () => {
    if (fecharMesId.length) {
      await sql`delete from fechamento_mensal where id = any(${sql.array(fecharMesId)}::uuid[])`
    }
  })

  const fechar = (cookie: string, base: string, mes: string) =>
    pedir('/api/fechamentos', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ base, mes }),
    })

  const reabrir = (cookie: string, id: string) =>
    pedir(`/api/fechamentos/${id}`, { method: 'DELETE', headers: { cookie } })

  test('mês fechado trava lançamento novo e edição; reabrir libera de novo', async () => {
    const dia = '2026-07-05'
    const [quebra1] = await lancar(andreina, [quebraEm('Raposa', dia)])

    const fechamento = await fechar(livia, 'Raposa', '2026-07')
    expect(fechamento.status).toBe(201)
    const { id: idFechamento } = (await fechamento.json()) as { id: string }
    fecharMesId.push(idFechamento)

    const novoNoMesFechado = await pedir('/api/registros', {
      method: 'POST',
      headers: { cookie: andreina, 'content-type': 'application/json' },
      body: JSON.stringify({ registros: [quebraEm('Raposa', '2026-07-10')] }),
    })
    expect(novoNoMesFechado.status).toBe(403)
    expect(((await novoNoMesFechado.json()) as { erro: string }).erro).toMatch(/fechado/i)

    const edicaoNoMesFechado = await pedir(`/api/registros/${quebra1!.id}`, {
      method: 'PUT',
      headers: { cookie: andreina, 'content-type': 'application/json' },
      body: JSON.stringify({ registros: [{ ...quebraEm('Raposa', dia), m2_quebrado: 9 }] }),
    })
    expect(edicaoNoMesFechado.status).toBe(403)
    const [linhaAntes] = await sql<Array<{ m2_quebrado: string }>>`
      select m2_quebrado from quebra where id = ${quebra1!.id}::uuid`
    expect(Number(linhaAntes!.m2_quebrado)).toBe(1)

    expect((await reabrir(livia, idFechamento)).status).toBe(204)

    const depoisDeReabrir = await pedir('/api/registros', {
      method: 'POST',
      headers: { cookie: andreina, 'content-type': 'application/json' },
      body: JSON.stringify({ registros: [quebraEm('Raposa', '2026-07-10')] }),
    })
    expect(depoisDeReabrir.status).toBe(201)
    const [quebra2] = (await depoisDeReabrir.json()) as Array<{ id: string }>
    quebras.push(quebra1!.id, quebra2!.id)
  })

  test('só quem vê todas as bases fecha e reabre o mês', async () => {
    const tentativaDeFechar = await fechar(andreina, 'Raposa', '2026-06')
    expect(tentativaDeFechar.status).toBe(403)

    const tentativaDeReabrir = await reabrir(andreina, crypto.randomUUID())
    expect(tentativaDeReabrir.status).toBe(403)
  })

  test('o fechamento é por base: fechar a Raposa não trava Imperatriz', async () => {
    const fechamento = await fechar(livia, 'Raposa', '2026-05')
    expect(fechamento.status).toBe(201)
    const { id: idFechamento } = (await fechamento.json()) as { id: string }
    fecharMesId.push(idFechamento)

    // A viagem de prova e de Imperatriz: passa mesmo com a Raposa fechada no mesmo mes.
    await lancar(livia, [{ ...viagem, data_saida: '2026-05-10', data_chegada: '2026-05-10' }])

    const naRaposaFechada = await pedir('/api/registros', {
      method: 'POST',
      headers: { cookie: livia, 'content-type': 'application/json' },
      body: JSON.stringify({ registros: [quebraEm('Raposa', '2026-05-10')] }),
    })
    expect(naRaposaFechada.status).toBe(403)
  })

  test('fechar o mesmo mês da mesma base duas vezes é recusado', async () => {
    const primeira = await fechar(livia, 'Raposa', '2026-04')
    expect(primeira.status).toBe(201)
    const { id: idFechamento } = (await primeira.json()) as { id: string }
    fecharMesId.push(idFechamento)

    const segunda = await fechar(livia, 'Raposa', '2026-04')
    expect(segunda.status).toBe(400)
    expect(((await segunda.json()) as { erro: string }).erro).toMatch(/já está fechada/i)
  })
})

/**
 * Lavagem nao exige orcamento nem OS, e lancar uma preventiva renova o `ultimo_km` do
 * item do plano (so para cima), que e o que faz a tabela de vencimento recalcular.
 */
describe('manutenção: lavagem sem documento e renovação do plano preventivo', () => {
  const lancar = async (registro: Record<string, unknown>): Promise<string> => {
    const resposta = await pedir('/api/registros', {
      method: 'POST',
      headers: { cookie: livia, 'content-type': 'application/json' },
      body: JSON.stringify({ registros: [registro] }),
    })
    expect(resposta.status).toBe(201)
    const [salva] = (await resposta.json()) as Array<{ id: string }>
    manutencoes.push(salva!.id)
    return salva!.id
  }
  const lavagem = { ...manutencaoRaposa, servico: 'Lavagem', valor: 250, data_entrada: '2026-09-09' }
  const kmDoItem = async (): Promise<number | null> => {
    const [item] = await sql<Array<{ ultimo_km: number | null }>>`
      select ip.ultimo_km from item_preventivo ip
      join veiculo v on v.id = ip.veiculo_id
      join tipo_preventivo tp on tp.id = ip.tipo_preventivo_id
      where v.placa = 'PTV0006' and tp.nome = 'Lavagem' and ip.apagado_em is null`
    return item!.ultimo_km
  }

  test('lavagem sem anexo é concluída; outro serviço sem anexo continua pendente', async () => {
    const idLavagem = await lancar(lavagem)
    const idCorretiva = await lancar({
      ...manutencaoRaposa, tipo_manutencao: 'corretiva', servico: 'Troca de embreagem', data_entrada: '2026-09-09',
    })
    const lista = (await (await pedir('/api/registros?base=Raposa', { headers: { cookie: livia } })).json()) as Array<Record<string, unknown>>
    expect(lista.find((r) => r['id'] === idLavagem)?.['status_documental']).toBe('concluido')
    expect(lista.find((r) => r['id'] === idCorretiva)?.['status_documental']).toBe('pendente')
  })

  test('lançar a lavagem renova o ultimo_km; km menor não faz o item andar para trás', async () => {
    const [original] = await sql<Array<{ ultimo_km: number | null }>>`
      select ip.ultimo_km from item_preventivo ip
      join veiculo v on v.id = ip.veiculo_id
      join tipo_preventivo tp on tp.id = ip.tipo_preventivo_id
      where v.placa = 'PTV0006' and tp.nome = 'Lavagem' and ip.apagado_em is null`
    expect(original).toBeDefined()
    try {
      await lancar({ ...lavagem, km_odometro: 987654 })
      expect(await kmDoItem()).toBe(987654)
      await lancar({ ...lavagem, km_odometro: 1000 })
      expect(await kmDoItem()).toBe(987654)
      // Corretiva e serviço fora do catálogo não mexem no plano.
      await lancar({ ...lavagem, tipo_manutencao: 'corretiva', km_odometro: 999999 })
      await lancar({ ...lavagem, servico: 'Serviço fora do catálogo', km_odometro: 999999 })
      expect(await kmDoItem()).toBe(987654)
    } finally {
      await sql`
        update item_preventivo set ultimo_km = ${original!.ultimo_km}
        where veiculo_id = (select id from veiculo where placa = 'PTV0006')
          and tipo_preventivo_id = (select id from tipo_preventivo where nome = 'Lavagem')`
    }
  })
})

/**
 * Rota local (SAO LUIS, lojas) nao tem diaria nem abastecimento: o custo da viagem pode ser
 * zero. Nas outras rotas combustivel mais diarias continua tendo que passar de zero. A regra
 * mora em `valoresDaViagem`, porque o banco nao tem mais o `viagem_custo_ck` e nao enxerga
 * `rota.local`.
 */
describe('viagem sem custo: so a rota local aceita', () => {
  const semCusto = { combustivel: 0, diarias: 0 }
  const saoLuis = { ...viagemRaposa, rota: 'SÃO LUÍS', ...semCusto, data_saida: '2026-09-20', data_chegada: '2026-09-20' }

  const lancarUma = async (registro: unknown) => {
    const resposta = await pedir('/api/registros', {
      method: 'POST',
      headers: { cookie: livia, 'content-type': 'application/json' },
      body: JSON.stringify({ registros: [registro] }),
    })
    const corpo = (await resposta.json().catch(() => null)) as Array<{ id: string }> | { erro?: string } | null
    if (resposta.status === 201 && Array.isArray(corpo)) viagens.push(corpo[0]!.id)
    return { status: resposta.status, corpo }
  }

  test('SÃO LUÍS sem combustível e sem diárias grava, com custo e % custo zerados', async () => {
    const { status, corpo } = await lancarUma(saoLuis)
    expect(status).toBe(201)
    const id = (corpo as Array<{ id: string }>)[0]!.id
    const [linha] = await sql<Array<{ custo_viagem: string; pct_custo: string; combustivel: string; diarias: string }>>`
      select custo_viagem, pct_custo, combustivel, diarias from viagem where id = ${id}::uuid`
    expect(Number(linha!.custo_viagem)).toBe(0)
    expect(Number(linha!.pct_custo)).toBe(0)
    expect(Number(linha!.combustivel)).toBe(0)
    expect(Number(linha!.diarias)).toBe(0)
  })

  test('rota que não é local continua recusando custo zero, com a mesma mensagem', async () => {
    const { status, erro } = await recusa([{ ...viagemRaposa, ...semCusto, data_saida: '2026-09-20', data_chegada: '2026-09-20' }])
    expect(status).toBe(400)
    expect(erro).toMatch(/combustível.*diárias/i)
    expect(erro).toMatch(/maior que zero/i)
  })

  test('a rota local com custo positivo também grava', async () => {
    const { status } = await lancarUma({ ...saoLuis, combustivel: 120, diarias: 0, data_saida: '2026-09-21', data_chegada: '2026-09-21' })
    expect(status).toBe(201)
  })

  test('editar uma viagem de rota local para custo zero é aceito; de rota longa, 400 e nada muda', async () => {
    const longa = await lancarUma({ ...viagemRaposa, data_saida: '2026-09-22', data_chegada: '2026-09-22' })
    const idLonga = (longa.corpo as Array<{ id: string }>)[0]!.id
    const editar = (id: string, registro: unknown) =>
      pedir(`/api/registros/${id}`, {
        method: 'PUT',
        headers: { cookie: livia, 'content-type': 'application/json' },
        body: JSON.stringify({ registros: [registro] }),
      })

    const recusada = await editar(idLonga, { ...viagemRaposa, ...semCusto, data_saida: '2026-09-22', data_chegada: '2026-09-22' })
    expect(recusada.status).toBe(400)
    const [antes] = await sql<Array<{ combustivel: string }>>`select combustivel from viagem where id = ${idLonga}::uuid`
    expect(Number(antes!.combustivel)).toBeGreaterThan(0)

    const local = await lancarUma({ ...saoLuis, combustivel: 80, data_saida: '2026-09-23', data_chegada: '2026-09-23' })
    const idLocal = (local.corpo as Array<{ id: string }>)[0]!.id
    const aceita = await editar(idLocal, { ...saoLuis, data_saida: '2026-09-23', data_chegada: '2026-09-23' })
    expect(aceita.status).toBe(200)
    const [depois] = await sql<Array<{ custo_viagem: string }>>`select custo_viagem from viagem where id = ${idLocal}::uuid`
    expect(Number(depois!.custo_viagem)).toBe(0)
  })
})

describe('registro de atividades', () => {
  const idsDoTeste: string[] = []

  afterAll(async () => {
    if (idsDoTeste.length) await sql`delete from atividade where registro_id = any(${sql.array(idsDoTeste)}::text[])`
  })

  const ler = (cookie: string, consulta = '') => pedir(`/api/atividades${consulta}`, { headers: { cookie } })

  test('lançar, alterar o km e apagar deixam três linhas, e a alteração mostra o antes e o depois', async () => {
    const [salva] = await lancar(livia, [{
      ...viagem, data_saida: '2026-10-14', data_chegada: '2026-10-14', km_saida: 1000, km_chegada: 9941,
      observacao: 'Prova das atividades',
    }])
    idsDoTeste.push(salva!.id)

    const editar = await pedir(`/api/registros/${salva!.id}`, {
      method: 'PUT',
      headers: { cookie: livia, 'content-type': 'application/json' },
      body: JSON.stringify({ registros: [{
        ...viagem, data_saida: '2026-10-14', data_chegada: '2026-10-14', km_saida: 1000, km_chegada: 1941,
        observacao: 'Prova das atividades',
      }] }),
    })
    expect(editar.status).toBe(200)

    const apagar = await pedir(`/api/registros/viagem/${salva!.id}`, { method: 'DELETE', headers: { cookie: livia } })
    expect(apagar.status).toBe(204)

    const linhas = await sql<Array<{ acao: string; tipo: string; resumo: string; mudancas: Array<{ campo: string; antes: string; depois: string }> | null }>>`
      select acao, tipo, resumo, mudancas from atividade where registro_id = ${salva!.id}`
    expect(linhas.map((l) => l.acao).sort()).toEqual(['alterou', 'apagou', 'criou'])
    const alterou = linhas.find((l) => l.acao === 'alterou')!
    expect(alterou.mudancas).toEqual([{ campo: 'Km de chegada', antes: '9941', depois: '1941' }])
    expect(alterou.resumo).toContain('DMG9D41')
    expect(linhas.every((l) => l.tipo === 'viagem')).toBe(true)
  })

  test('gravar sem mudar nada não deixa linha de alteração', async () => {
    const [salva] = await lancar(livia, [{ ...viagem, data_saida: '2026-10-15', data_chegada: '2026-10-15' }])
    idsDoTeste.push(salva!.id)
    const mesmo = await pedir(`/api/registros/${salva!.id}`, {
      method: 'PUT',
      headers: { cookie: livia, 'content-type': 'application/json' },
      body: JSON.stringify({ registros: [{ ...viagem, data_saida: '2026-10-15', data_chegada: '2026-10-15' }] }),
    })
    expect(mesmo.status).toBe(200)
    const [linha] = await sql<Array<{ n: number }>>`
      select count(*)::int as n from atividade where registro_id = ${salva!.id} and acao = 'alterou'`
    expect(linha!.n).toBe(0)
  })

  test('uma gravação recusada não deixa rastro', async () => {
    const [antes] = await sql<Array<{ n: number }>>`select count(*)::int as n from atividade`
    const resposta = await pedir('/api/registros', {
      method: 'POST',
      headers: { cookie: livia, 'content-type': 'application/json' },
      body: JSON.stringify({
        registros: [{ ...viagem, combustivel: 0, diarias: 0, data_saida: '2026-10-16', data_chegada: '2026-10-16' }],
      }),
    })
    expect(resposta.status).toBe(400)
    const [depois] = await sql<Array<{ n: number }>>`select count(*)::int as n from atividade`
    expect(depois!.n).toBe(antes!.n)
  })

  test('só quem administra vê as atividades: operador recebe 403, sem sessão 401, filtro inválido 400', async () => {
    expect((await ler(andreina)).status).toBe(403)
    expect((await pedir('/api/atividades')).status).toBe(401)
    expect((await ler(livia, '?tipo=outro')).status).toBe(400)
    const boa = await ler(livia, '?limite=2')
    expect(boa.status).toBe(200)
    const corpo = (await boa.json()) as { atividades: unknown[]; temMais: boolean }
    expect(corpo.atividades.length).toBeLessThanOrEqual(2)
    expect(typeof corpo.temMais).toBe('boolean')
  })
})

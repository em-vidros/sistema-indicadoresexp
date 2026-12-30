/**
 * Regras que o servidor parece prometer e nao cumpre, cada uma com o menor caso que a quebra.
 * `test.failing` passa enquanto o defeito existe e reprova no dia do conserto.
 */
import { afterEach, beforeAll, expect, test } from 'bun:test'
import { criarDb } from '@ind/db'
import { cookieDaLivia, pedir, sql } from './ajuda.ts'

let cookie = ''
beforeAll(async () => {
  cookie = await cookieDaLivia()
})
afterEach(async () => {
  await sql`delete from abastecimento where data >= '2032-01-01'`
  await sql`delete from viagem where data_saida >= '2032-01-01'`
  await sql`delete from quebra where data >= '2032-01-01'`
  await sql`delete from fechamento_mensal where mes >= '2032-01-01'`
})

const chamar = (metodo: string, caminho: string, corpo?: unknown) => pedir(caminho, {
  method: metodo,
  headers: { cookie, 'content-type': 'application/json' },
  ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
})
const lancar = async (registro: unknown) => {
  const resposta = await chamar('POST', '/api/registros', { registros: [registro] })
  if (resposta.status !== 201) throw new Error(`nao lancou: ${await resposta.text()}`)
  return ((await resposta.json()) as Array<{ id: string }>)[0]!.id
}

const viagem = {
  tipo: 'viagem', base: 'Raposa', data_saida: '2032-03-10', hora_saida: '08:00', data_chegada: '2032-03-10',
  hora_prevista: null, data_prevista: null, hora_chegada: '18:30', motorista: 'Anderson Penha Dos Anjos',
  veiculo: 'PTV0006', rota: 'PINHEIRO', km_saida: 1000, km_chegada: 1200, valor_carga: 10000, combustivel: 500,
  diarias: 200, m2: 50, peso_kg: 1000, observacao: '',
}
const avulso = {
  tipo: 'abastecimento', base: 'Raposa', data: '2032-03-11', placa: 'PTV0006', motorista: viagem.motorista,
  rota: 'PINHEIRO', litros: 10, vl_litro: 6, km: 1100, posto: 'P', slot: null, viagem_longa: false,
}
const quebra = { tipo: 'quebra', base: 'Raposa', data: '2032-03-10', m2_expedido: 10, m2_quebrado: 1, observacao: '' }

/** O estado final, lido fora do `expect` que falha, para o preparo quebrado nao passar por defeito. */
async function aoContrario(preparo: () => Promise<boolean>): Promise<void> {
  expect(await preparo()).toBe(true)
}

test.failing('byte nulo num campo de texto e 400, e nao 500', async () => {
  const { status } = await chamar('POST', '/api/registros', { registros: [{ ...quebra, observacao: 'a\0b' }] })
  expect(status).toBe(400)
})

test.failing('com o mes fechado, nenhum lancamento entra nele, nem o que ja estava a caminho', () =>
  aoContrario(async () => {
    // Outra conexao segura o veiculo, entao o INSERT da viagem para depois de conferir o mes.
    const outra = criarDb().sql
    try {
      const reserva = await outra.reserve()
      await reserva`begin`
      await reserva`select id from veiculo where placa = 'PTV0006' for update`
      const aCaminho = chamar('POST', '/api/registros', { registros: [viagem] })
      while ((await sql`select 1 from pg_stat_activity where wait_event_type = 'Lock' and datname = current_database()`).length === 0) await Bun.sleep(5)
      const fechou = await chamar('POST', '/api/fechamentos', { base: 'Raposa', mes: '2032-03' })
      await reserva`commit`
      reserva.release()
      return !(fechou.status === 201 && (await aCaminho).status === 201)
    } finally {
      await outra.end()
    }
  }))

test.failing('Limpar hoje leva junto o abastecimento ligado a viagem, como o apagar de uma viagem so leva', () =>
  aoContrario(async () => {
    const viagemId = await lancar(viagem)
    const avulsoId = await lancar(avulso)
    const ligou = await chamar('POST', `/api/abastecimentos/${avulsoId}/vincular`, { viagemId, outraPlaca: false })
    if (ligou.status !== 200) throw new Error(`nao ligou: ${await ligou.text()}`)
    await chamar('DELETE', '/api/registros?base=Raposa&data=2032-03-10')
    const [linha] = await sql<{ apagado: boolean }[]>`select apagado_em is not null as apagado from abastecimento where id = ${avulsoId}`
    return linha!.apagado
  }))

test.failing('o combustivel da viagem e a soma dos abastecimentos dela', () =>
  aoContrario(async () => {
    const id = await lancar({ ...viagem, combustivel: 500, paradas: [{ litros: 10, vl_litro: 6, posto: 'P', km: null }] })
    const [linha] = await sql<{ igual: boolean }[]>`
      select v.combustivel = sum(p.valor_total) as igual from viagem v
      join abastecimento a on a.viagem_id = v.id join abastecimento_parada p on p.abastecimento_id = a.id
      where v.id = ${id} group by v.id`
    return linha!.igual
  }))

/**
 * Ligar um abastecimento avulso a uma viagem, pela API: as sugestoes, a confirmacao, o
 * combustivel da viagem recalculado e as recusas (placa diferente, viagem cheia, permissao).
 * Os lancamentos usam o dia 2026-11-xx, e a limpeza apaga tudo o que criaram.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { cookieDaLivia, cookieDe, pedir, sql } from './ajuda.ts'

let livia = ''
let andreina = ''
const viagens: string[] = []
const abastecimentos: string[] = []

beforeAll(async () => {
  ;[livia, andreina] = await Promise.all([cookieDaLivia(), cookieDe('andreina', 'SENHA_ANDREINA')])
})

afterAll(async () => {
  const ids = [...viagens]
  if (ids.length) {
    await sql`delete from abastecimento_parada where abastecimento_id in (select id from abastecimento where viagem_id = any(${sql.array(ids)}::uuid[]))`
    await sql`delete from abastecimento where viagem_id = any(${sql.array(ids)}::uuid[])`
  }
  if (abastecimentos.length) {
    await sql`delete from abastecimento_parada where abastecimento_id = any(${sql.array(abastecimentos)}::uuid[])`
    await sql`delete from abastecimento where id = any(${sql.array(abastecimentos)}::uuid[])`
  }
  const todos = [...viagens, ...abastecimentos]
  if (todos.length) await sql`delete from atividade where registro_id = any(${sql.array(todos)}::text[])`
  if (viagens.length) await sql`delete from viagem where id = any(${sql.array(viagens)}::uuid[])`
})

const viagem = {
  tipo: 'viagem', base: 'Imperatriz', data_saida: '2026-11-03', hora_saida: '08:00', data_chegada: '2026-11-05',
  hora_prevista: '18:00', hora_chegada: '18:30', motorista: 'Nataniel Pereira Rocha', veiculo: 'DMG9D41',
  rota: 'PARAUAPEBAS', km_saida: 1000, km_chegada: 2000, valor_carga: 10000, combustivel: 300, diarias: 0,
  m2: 50, peso_kg: 1000, observacao: 'Prova do vinculo',
}

const avulso = (extra: Record<string, unknown> = {}) => ({
  tipo: 'abastecimento', base: 'Imperatriz', data: '2026-11-04', placa: 'DMG9D41', motorista: 'Nataniel Pereira Rocha',
  rota: null, litros: 100, vl_litro: 7, km: 1500, posto: 'Posto da prova', slot: null, viagem_longa: false, ...extra,
})

async function lancar(cookie: string, registros: unknown[]) {
  const resposta = await pedir('/api/registros', {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ registros }),
  })
  expect(resposta.status).toBe(201)
  return (await resposta.json()) as Array<{ id: string; tipo: string }>
}

const novaViagem = async (extra: Record<string, unknown> = {}) => {
  const [salva] = await lancar(livia, [{ ...viagem, ...extra }])
  viagens.push(salva!.id)
  return salva!.id
}
const novoAvulso = async (extra: Record<string, unknown> = {}) => {
  const [salvo] = await lancar(livia, [avulso(extra)])
  abastecimentos.push(salvo!.id)
  return salvo!.id
}
const sugestoes = (cookie: string, id: string) =>
  pedir(`/api/abastecimentos/${id}/viagens-provaveis`, { headers: { cookie } })
const ligar = (cookie: string, id: string, viagemId: string) =>
  pedir(`/api/abastecimentos/${id}/vincular`, {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ viagemId }),
  })

describe('ligar o abastecimento avulso a uma viagem', () => {
  test('o avulso sugere a viagem da mesma placa que o cobre, e ligar recalcula o combustível da viagem', async () => {
    const idViagem = await novaViagem()
    const idAvulso = await novoAvulso()

    const lista = (await (await sugestoes(livia, idAvulso)).json()) as { viagens: Array<{ id: string; dentro_do_periodo: boolean; cabe: boolean }> }
    expect(lista.viagens.map((v) => v.id)).toContain(idViagem)
    expect(lista.viagens.find((v) => v.id === idViagem)).toMatchObject({ dentro_do_periodo: true, cabe: true })

    const resposta = await ligar(livia, idAvulso, idViagem)
    expect(resposta.status).toBe(200)
    expect(await resposta.json()).toMatchObject({ viagem_id: idViagem, combustivel: 700, paradas_na_viagem: 1 })

    const [linha] = await sql<Array<{ viagem_id: string | null; rota_id: string | null }>>`
      select viagem_id, rota_id from abastecimento where id = ${idAvulso}::uuid`
    expect(linha!.viagem_id).toBe(idViagem)
    expect(linha!.rota_id).not.toBeNull()
    const [v] = await sql<Array<{ combustivel: string }>>`select combustivel from viagem where id = ${idViagem}::uuid`
    expect(Number(v!.combustivel)).toBe(700)
  })

  test('ligar o mesmo abastecimento duas vezes é recusado, e a sugestão some', async () => {
    const idViagem = await novaViagem({ data_saida: '2026-11-10', data_chegada: '2026-11-10' })
    const idAvulso = await novoAvulso({ data: '2026-11-10' })
    expect((await ligar(livia, idAvulso, idViagem)).status).toBe(200)
    const de_novo = await ligar(livia, idAvulso, idViagem)
    expect(de_novo.status).toBe(400)
    expect(((await de_novo.json()) as { erro: string }).erro).toContain('já está ligado')
  })

  test('viagem que já tem abastecimento recebe as paradas do avulso, até 3, e o avulso sai do histórico', async () => {
    const idViagem = await novaViagem({
      data_saida: '2026-11-12', data_chegada: '2026-11-12',
      paradas: [{ litros: 50, vl_litro: 6, posto: 'X', km: 100 }, { litros: 10, vl_litro: 6, posto: 'Y', km: 200 }],
    })
    const idAvulso = await novoAvulso({ data: '2026-11-12', litros: 40, vl_litro: 7 })
    const resposta = await ligar(livia, idAvulso, idViagem)
    expect(resposta.status).toBe(200)
    expect(await resposta.json()).toMatchObject({ paradas_na_viagem: 3, combustivel: 50 * 6 + 10 * 6 + 40 * 7 })

    // Quarta parada não cabe: a viagem fica com 3, e o avulso novo é recusado com a frase.
    const outro = await novoAvulso({ data: '2026-11-12' })
    const cheia = await ligar(livia, outro, idViagem)
    expect(cheia.status).toBe(400)
    expect(((await cheia.json()) as { erro: string }).erro).toContain('cabem no máximo 3')
    const lista = (await (await sugestoes(livia, outro)).json()) as { viagens: Array<{ id: string; cabe: boolean }> }
    expect(lista.viagens.find((v) => v.id === idViagem)?.cabe).toBe(false)
  })

  test('placa diferente é 400, e a viagem não ganha o abastecimento', async () => {
    const idViagem = await novaViagem({ data_saida: '2026-11-15', data_chegada: '2026-11-15' })
    const idAvulso = await novoAvulso({ data: '2026-11-15', placa: 'SND9C34' })
    const resposta = await ligar(livia, idAvulso, idViagem)
    expect(resposta.status).toBe(400)
    expect(((await resposta.json()) as { erro: string }).erro).toContain('placa do abastecimento é diferente')
    const [v] = await sql<Array<{ combustivel: string }>>`select combustivel from viagem where id = ${idViagem}::uuid`
    expect(Number(v!.combustivel)).toBe(300)
  })

  test('abastecimento longe de qualquer viagem não sugere nada', async () => {
    const idAvulso = await novoAvulso({ data: '2026-11-28' })
    const lista = (await (await sugestoes(livia, idAvulso)).json()) as { viagens: unknown[] }
    expect(lista.viagens).toEqual([])
  })

  test('operador de outra base leva 403 nas duas rotas; id inválido é 400, desconhecido é 404, sem sessão é 401', async () => {
    const idViagem = await novaViagem({ data_saida: '2026-11-18', data_chegada: '2026-11-18' })
    const idAvulso = await novoAvulso({ data: '2026-11-18' })
    expect((await sugestoes(andreina, idAvulso)).status).toBe(403)
    expect((await ligar(andreina, idAvulso, idViagem)).status).toBe(403)
    expect((await sugestoes(livia, 'nao-e-uuid')).status).toBe(400)
    expect((await sugestoes(livia, '00000000-0000-4000-8000-000000000000')).status).toBe(404)
    expect((await ligar(livia, idAvulso, '00000000-0000-4000-8000-000000000000')).status).toBe(404)
    expect((await pedir(`/api/abastecimentos/${idAvulso}/viagens-provaveis`)).status).toBe(401)
  })

  test('a ligação deixa linhas no registro de atividades: o abastecimento e a viagem', async () => {
    const idViagem = await novaViagem({ data_saida: '2026-11-20', data_chegada: '2026-11-20' })
    const idAvulso = await novoAvulso({ data: '2026-11-20' })
    await ligar(livia, idAvulso, idViagem)
    const linhas = await sql<Array<{ tipo: string; mudancas: Array<{ campo: string }> | null }>>`
      select tipo, mudancas from atividade where registro_id = any(${sql.array([idViagem, idAvulso])}::text[]) and acao = 'alterou'`
    expect(linhas.map((l) => l.tipo).sort()).toEqual(['abastecimento', 'viagem'])
    expect(linhas.find((l) => l.tipo === 'abastecimento')!.mudancas![0]!.campo).toBe('Viagem')
    expect(linhas.find((l) => l.tipo === 'viagem')!.mudancas!.map((m) => m.campo)).toContain('Combustível')
  })
})

describe('escolher a viagem quando a sugestão não serve, e definir só a rota', () => {
  const escolher = (cookie: string, id: string, consulta = '') =>
    pedir(`/api/abastecimentos/${id}/viagens${consulta}`, { headers: { cookie } })
  const definir = (cookie: string, id: string, rotaId: string | null) =>
    pedir(`/api/abastecimentos/${id}/rota`, {
      method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ rotaId }),
    })

  test('abastecimento longe de qualquer viagem: não sugere, mas a lista de escolha mostra a viagem da placa', async () => {
    const idViagem = await novaViagem({ data_saida: '2026-10-05', data_chegada: '2026-10-05' })
    const idAvulso = await novoAvulso({ data: '2026-11-27' })
    const sugeridas = (await (await sugestoes(livia, idAvulso)).json()) as { viagens: unknown[] }
    expect(sugeridas.viagens).toEqual([])

    const lista = (await (await escolher(livia, idAvulso)).json()) as { viagens: Array<{ id: string; mesma_placa: boolean }> }
    expect(lista.viagens.map((v) => v.id)).toContain(idViagem)
    expect(lista.viagens.every((v) => v.mesma_placa)).toBe(true)
    expect((await ligar(livia, idAvulso, idViagem)).status).toBe(200)
  })

  test('todas as placas e a busca por rota; outra placa só liga com a confirmação explícita', async () => {
    const idViagem = await novaViagem({ data_saida: '2026-10-07', data_chegada: '2026-10-07', veiculo: 'SND9C34' })
    const idAvulso = await novoAvulso({ data: '2026-11-27' })
    const mesma = (await (await escolher(livia, idAvulso, '?placas=mesma')).json()) as { viagens: Array<{ id: string }> }
    expect(mesma.viagens.map((v) => v.id)).not.toContain(idViagem)
    const todas = (await (await escolher(livia, idAvulso, '?placas=todas&busca=parauapebas')).json()) as { viagens: Array<{ id: string; mesma_placa: boolean }> }
    expect(todas.viagens.find((v) => v.id === idViagem)?.mesma_placa).toBe(false)

    expect((await ligar(livia, idAvulso, idViagem)).status).toBe(400)
    const confirmada = await pedir(`/api/abastecimentos/${idAvulso}/vincular`, {
      method: 'POST', headers: { cookie: livia, 'content-type': 'application/json' },
      body: JSON.stringify({ viagemId: idViagem, outraPlaca: true }),
    })
    expect(confirmada.status).toBe(200)
  })

  test('definir a rota do abastecimento sem viagem, tirar, e as recusas', async () => {
    const [imperatriz] = await sql<Array<{ id: string }>>`
      select r.id from rota r join base b on b.id = r.base_id where b.nome = 'Imperatriz' and r.nome = 'PARAUAPEBAS'`
    const [raposa] = await sql<Array<{ id: string }>>`
      select r.id from rota r join base b on b.id = r.base_id where b.nome = 'Raposa' limit 1`
    const idAvulso = await novoAvulso({ data: '2026-11-26' })

    const definida = await definir(livia, idAvulso, imperatriz!.id)
    expect(definida.status).toBe(200)
    expect(await definida.json()).toMatchObject({ id: idAvulso, rota: 'PARAUAPEBAS' })
    const [linha] = await sql<Array<{ rota_id: string | null; viagem_id: string | null }>>`
      select rota_id, viagem_id from abastecimento where id = ${idAvulso}::uuid`
    expect(linha).toEqual({ rota_id: imperatriz!.id, viagem_id: null })

    expect((await definir(livia, idAvulso, raposa!.id)).status).toBe(400)
    expect((await definir(andreina, idAvulso, imperatriz!.id)).status).toBe(403)
    expect((await definir(livia, 'nao-e-uuid', null)).status).toBe(400)
    expect((await definir(livia, idAvulso, null)).status).toBe(200)
    const [sem] = await sql<Array<{ rota_id: string | null }>>`select rota_id from abastecimento where id = ${idAvulso}::uuid`
    expect(sem!.rota_id).toBeNull()
  })
})

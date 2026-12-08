import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { erroDoBanco, responderFalha, traduzirFalha } from '../src/falhas.ts'

/** O drizzle embrulha o erro do Postgres: a mensagem e a "Failed query", o erro de verdade esta no `cause`. */
function embrulhado(code: string, extra: Record<string, unknown> = {}): Error {
  const interno = Object.assign(new Error('erro do postgres'), { code, ...extra })
  return Object.assign(new Error('Failed query: insert into ...'), { cause: interno })
}

describe('o erro do banco dito em frase', () => {
  test('chave duplicada no abastecimento da viagem (o caso do 500 de dezembro) vira 409 com a ação a tomar', () => {
    const falha = traduzirFalha(embrulhado('23505', { constraint_name: 'abastecimento_viagem_uk' }))
    expect(falha.status).toBe(409)
    expect(falha.erro).toContain('já tem um abastecimento')
    expect(falha.codigo).toBeNull()
    expect(falha.tecnico).toEqual({ sqlstate: '23505', regra: 'abastecimento_viagem_uk' })
  })

  test('o nome da regra vem como constraint_name (postgres-js) ou constraint (outros drivers)', () => {
    expect(erroDoBanco(embrulhado('23514', { constraint: 'viagem_chegada_ordem_ck' }))?.constraint).toBe('viagem_chegada_ordem_ck')
    expect(traduzirFalha(embrulhado('23514', { constraint_name: 'viagem_chegada_ordem_ck' })).erro)
      .toBe('A chegada não pode ser anterior à saída.')
  })

  test('regra sem frase própria ainda diz o nome dela, para saber onde olhar', () => {
    const falha = traduzirFalha(embrulhado('23514', { constraint_name: 'regra_nova_ck' }))
    expect(falha.status).toBe(400)
    expect(falha.erro).toContain('regra_nova_ck')
    expect(traduzirFalha(embrulhado('23505', { constraint_name: 'outra_uk' })).erro).toContain('outra_uk')
  })

  test('chave estrangeira, campo obrigatório, número grande, formato inválido e concorrência', () => {
    expect(traduzirFalha(embrulhado('23503')).status).toBe(409)
    const nulo = traduzirFalha(embrulhado('23502', { column_name: 'veiculo_id' }))
    expect(nulo.status).toBe(400)
    expect(nulo.erro).toContain('veiculo_id')
    expect(traduzirFalha(embrulhado('22003')).status).toBe(400)
    expect(traduzirFalha(embrulhado('22P02')).status).toBe(400)
    expect(traduzirFalha(embrulhado('40P01')).status).toBe(409)
  })

  test('banco fora do ar é 503, com SQLSTATE de conexão ou sem ele', () => {
    expect(traduzirFalha(embrulhado('08006')).status).toBe(503)
    expect(traduzirFalha(embrulhado('57P01')).status).toBe(503)
    expect(traduzirFalha(Object.assign(new Error('x'), { code: 'ECONNREFUSED' })).status).toBe(503)
    expect(traduzirFalha(new Error('Connection terminated unexpectedly')).status).toBe(503)
  })

  test('o que não tem tradução é 500 com um código, e o mesmo código vai na frase', () => {
    const falha = traduzirFalha(new TypeError('undefined is not a function'), () => 'AB12CD')
    expect(falha.status).toBe(500)
    expect(falha.codigo).toBe('AB12CD')
    expect(falha.erro).toContain('AB12CD')
    expect(traduzirFalha(embrulhado('XX000'), () => 'ZZ99ZZ').status).toBe(500)
  })

  test('valores que não são erro não estouram a tradução', () => {
    expect(traduzirFalha('texto solto', () => 'K1').status).toBe(500)
    expect(traduzirFalha(null, () => 'K2').status).toBe(500)
    expect(erroDoBanco(undefined)).toBeNull()
  })
})

describe('o app responde a falha sem tratamento', () => {
  const app = new Hono()
  app.onError(responderFalha)
  app.get('/api/duplicado', () => {
    throw embrulhado('23505', { constraint_name: 'abastecimento_viagem_uk' })
  })
  app.get('/api/estranho', () => {
    throw new Error('algo que ninguém previu')
  })
  app.get('/api/http', () => {
    throw new HTTPException(418, { message: 'sou um bule' })
  })
  app.get('/pagina', () => {
    throw new Error('falha numa página')
  })

  test('na API a falha vira JSON com a frase e o status certo', async () => {
    const original = console.error
    console.error = () => {}
    try {
      const resposta = await app.request('/api/duplicado')
      expect(resposta.status).toBe(409)
      const corpo = (await resposta.json()) as { erro: string; codigo?: string }
      expect(corpo.erro).toContain('já tem um abastecimento')
      expect(corpo.codigo).toBeUndefined()
    } finally {
      console.error = original
    }
  })

  test('o 500 da API traz o código na frase e no corpo, e o log leva o mesmo código', async () => {
    const linhas: string[] = []
    const original = console.error
    console.error = (...partes: unknown[]) => void linhas.push(String(partes[0]))
    try {
      const resposta = await app.request('/api/estranho')
      expect(resposta.status).toBe(500)
      const corpo = (await resposta.json()) as { erro: string; codigo: string }
      expect(corpo.codigo).toMatch(/^[0-9A-F]{6}$/)
      expect(corpo.erro).toContain(corpo.codigo)
      const log = JSON.parse(linhas[0]!) as { codigo: string; caminho: string; mensagem: string }
      expect(log).toMatchObject({ codigo: corpo.codigo, caminho: '/api/estranho' })
      expect(log.mensagem).toContain('algo que ninguém previu')
    } finally {
      console.error = original
    }
  })

  test('HTTPException segue com a resposta dela, e página fora da API continua com texto simples', async () => {
    const original = console.error
    console.error = () => {}
    try {
      expect((await app.request('/api/http')).status).toBe(418)
      const pagina = await app.request('/pagina')
      expect(pagina.status).toBe(500)
      expect(await pagina.text()).toBe('Erro interno do servidor')
    } finally {
      console.error = original
    }
  })
})

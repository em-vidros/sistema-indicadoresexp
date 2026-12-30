/** As regras de seguranca e de traducao do servidor, para qualquer entrada. Sem banco. */
import { describe, expect, test } from 'bun:test'
import { resolve, sep } from 'node:path'
import { normalizarMedida, novoSaldo, TIPOS_DE_MOVIMENTO } from '@ind/db'
import fc from 'fast-check'
import { caminhoPedido, dentroDe } from '../src/arquivos.ts'
import { confereEtiqueta, etiquetaDe } from '../src/etiqueta.ts'
import { erroDoBanco, traduzirFalha } from '../src/falhas.ts'
import { destinoSeguro } from '../src/portao.ts'

/** Texto feito dos pedacos com que se monta um ataque de caminho ou de redirecionamento. */
const hostil = fc.array(
  fc.oneof(fc.constantFrom('/', '//', '\\', '..', '.', '://', '%2e', '%2f', '%5c', '%00', '%25', '\t', '\n', '@', 'evil.com', 'http:', 'docs', 'a.pdf'), fc.string({ maxLength: 3 })),
  { maxLength: 10 },
).map((p) => p.join(''))

describe('entrada de fora', () => {
  test('destino aceito nunca sai do site', () => {
    fc.assert(fc.property(hostil, (texto) => {
      for (const bruto of [texto, `/${texto}`]) {
        const destino = destinoSeguro(bruto)
        if (destino !== null) expect(new URL(destino, 'https://casa.local').origin).toBe('https://casa.local')
      }
    }), { numRuns: 3000 })
  })

  test('caminho pedido nunca sai da pasta nem carrega byte nulo', () => {
    const raiz = resolve('docs')
    fc.assert(fc.property(hostil, (texto) => {
      const caminho = caminhoPedido(`http://casa.local/${texto}`)
      if (caminho === null) return
      expect(caminho).not.toContain('\0')
      const alvo = dentroDe(raiz, caminho)
      if (alvo !== null) expect(alvo === raiz || alvo.startsWith(raiz + sep)).toBe(true)
    }), { numRuns: 3000 })
  })
})

test('a etiqueta confere fraca, forte ou no meio de uma lista, e outra nao confere', () => {
  fc.assert(fc.property(fc.string(), fc.string(), fc.constantFrom('', 'W/'), (a, b, fraca) => {
    const [ea, eb] = [etiquetaDe(a), etiquetaDe(b)]
    expect(confereEtiqueta(`"x", ${fraca}${ea}`, ea)).toBe(true)
    expect(confereEtiqueta(`${fraca}${eb}`, ea)).toBe(a === b)
    expect(confereEtiqueta(null, ea)).toBe(false)
  }))
})

test('toda falha vira frase; codigo so no 500, e recusa do banco por dado ruim nunca e 500', () => {
  const sqlstate = fc.oneof(fc.constantFrom('23505', '23514', '23503', '23502', '22003', '22P02', '22007', '22008', '40001', '40P01'), fc.stringMatching(/^[0-9A-Z]{5}$/))
  fc.assert(fc.property(sqlstate, fc.nat(6), (code, fundo) => {
    let falha: unknown = { code, constraint_name: 'regra_x' }
    for (let i = 0; i < fundo; i++) falha = new Error('embrulho', { cause: falha })
    expect(erroDoBanco(falha)?.code).toBe(code)
    const t = traduzirFalha(falha, () => 'ABC123')
    expect(t.erro.length).toBeGreaterThan(10)
    expect(t.codigo !== null).toBe(t.status === 500)
    if (/^(23505|23514|23503|23502|22003|22P02|22007|22008|40001|40P01)$/.test(code)) expect(t.status).toBeLessThan(500)
  }))
})

describe('estoque de pneus', () => {
  test('nenhuma movimentacao aceita deixa saldo negativo ou quebrado', () => {
    fc.assert(fc.property(fc.constantFrom(...TIPOS_DE_MOVIMENTO), fc.nat(20), fc.oneof(fc.integer({ min: -3, max: 24 }), fc.double()), (tipo, saldo, quantidade) => {
      const r = novoSaldo(tipo, saldo, quantidade)
      if ('saldo' in r) expect(Number.isInteger(r.saldo) && r.saldo >= 0).toBe(true)
    }), { numRuns: 5000 })
  })

  test('normalizar a medida duas vezes e o mesmo que uma', () => {
    fc.assert(fc.property(fc.string(), (texto) => expect(normalizarMedida(normalizarMedida(texto))).toBe(normalizarMedida(texto))))
  })
})

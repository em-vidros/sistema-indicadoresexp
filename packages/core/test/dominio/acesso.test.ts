import { describe, expect, test } from 'bun:test'
import { CAPACIDADES, Papel, baseFixaCoerente } from '../../src/dominio/acesso.ts'

describe('CAPACIDADES', () => {
  test('os tres papeis do enum estao na tabela, e so eles', () => {
    expect(Object.keys(CAPACIDADES).sort()).toEqual([...Papel.options].sort())
  })

  test('so o admin gerencia usuarios, e operador nao edita cadastro', () => {
    expect(CAPACIDADES.admin).toEqual({
      todasAsBases: true,
      gerenciaUsuarios: true,
      editaCadastro: true,
      veGestao: true,
    })
    expect(CAPACIDADES.gestor.gerenciaUsuarios).toBe(false)
    expect(CAPACIDADES.gestor.editaCadastro).toBe(true)
    expect(CAPACIDADES.operador.editaCadastro).toBe(false)
  })

  test('admin e gestor veem os paineis de gestao, operador nao', () => {
    expect(CAPACIDADES.admin.veGestao).toBe(true)
    expect(CAPACIDADES.gestor.veGestao).toBe(true)
    expect(CAPACIDADES.operador.veGestao).toBe(false)
  })

  /**
   * O CHECK `user_papel_base_ck` compara com `'admin'` literal, porque SQL nao le
   * esta tabela. Enquanto admin for o unico papel com `todasAsBases`, as duas
   * frases dizem o mesmo. Este teste e o que avisa no dia em que deixarem: quem
   * marcar `todasAsBases` no gestor quebra aqui, e nao seis meses depois num
   * INSERT recusado em producao.
   */
  test('admin e o unico papel com todasAsBases, que e o que o CHECK do banco assume', () => {
    const comTodas = Papel.options.filter((papel) => CAPACIDADES[papel].todasAsBases)
    expect(comTodas).toEqual(['admin'])
  })
})

describe('baseFixaCoerente', () => {
  test('admin sem base passa, admin com base nao', () => {
    expect(baseFixaCoerente('admin', false)).toBe(true)
    expect(baseFixaCoerente('admin', true)).toBe(false)
  })

  test('gestor e operador precisam de base fixa', () => {
    expect(baseFixaCoerente('gestor', true)).toBe(true)
    expect(baseFixaCoerente('gestor', false)).toBe(false)
    expect(baseFixaCoerente('operador', true)).toBe(true)
    expect(baseFixaCoerente('operador', false)).toBe(false)
  })
})

import { describe, expect, test } from 'bun:test'
import {
  PLANO_2027_IMPERATRIZ,
  PLANO_2027_RAPOSA,
  calendarioDaPlaca,
  cargaPorMes,
  mesDe2027,
  mesesAteOProximo,
  planoDaBase,
} from '../src/js/calendario-preventiva.ts'

function de(placa: string) {
  const achada = PLANO_2027_RAPOSA.find((p) => p.placa === placa)
  if (achada === undefined) throw new Error(`placa fora do plano: ${placa}`)
  return achada
}

const meses = (placa: string, realizadas: Array<{ mes: number; km: number | null }> = []) =>
  calendarioDaPlaca(de(placa), realizadas).celulas.map((c) => c.mes)

describe('o calendario de motor de 2027 bate com o quadro entregue', () => {
  // Os meses abaixo sao os do PGQ MAN preenchido em 17/12/2026, que a Livia confirmou.
  test.each([
    ['SMQ2I80', [1, 7]],
    ['SMP6F86', [1, 6, 11]],
    ['SMW0B96', [2, 7, 12]],
    ['PTV0006', [2, 9]],
    ['ROW3A87', [2, 7, 12]],
    ['PTT0004', [3, 9]],
    ['SMO2J13', [4, 12]],
  ])('%s cai nos meses esperados', (placa, esperado) => {
    expect(meses(placa)).toEqual(esperado)
  })

  test('o km estimado do primeiro servico e o do quadro', () => {
    const km = (placa: string) => calendarioDaPlaca(de(placa)).celulas[0]?.km
    expect(km('SMQ2I80')).toBe(62296)
    expect(km('SMP6F86')).toBe(168637)
    expect(km('SMW0B96')).toBe(128484)
    expect(km('ROW3A87')).toBe(222173)
  })

  test('so a SMQ2I80 sai vencida, porque ja passou dos 20.000 km', () => {
    const vencidas = PLANO_2027_RAPOSA.filter(
      (p) => calendarioDaPlaca(p).celulas[0]?.situacao === 'vencida',
    ).map((p) => p.placa)
    expect(vencidas).toEqual(['SMQ2I80'])
  })

  test('a carga da oficina soma tres em fevereiro, julho e dezembro', () => {
    const carga = cargaPorMes(PLANO_2027_RAPOSA.map((p) => calendarioDaPlaca(p)))
    expect(carga).toEqual([2, 3, 1, 1, 0, 1, 3, 0, 2, 0, 1, 3])
  })

  test('o primeiro servico depois de 2027 e informado', () => {
    expect(calendarioDaPlaca(de('SMQ2I80')).depoisDe2027).toEqual({ mes: 1, ano: 2028 })
    expect(calendarioDaPlaca(de('SMO2J13')).depoisDe2027).toEqual({ mes: 8, ano: 2028 })
  })
})

describe('uma preventiva lancada muda o calendario', () => {
  test('a feita vira realizada e o proximo sai dela', () => {
    const cal = calendarioDaPlaca(de('SMP6F86'), [{ mes: 1, km: 168900 }])
    expect(cal.celulas[0]).toEqual({ mes: 1, situacao: 'realizado', km: 168900 })
    // 30.000 km a 5.260 km/mes = 5 meses, e o km parte do km lido, nao do estimado.
    expect(cal.celulas[1]).toEqual({ mes: 6, situacao: 'previsto', km: 168900 + 5260 * 5 })
    expect(cal.celulas.filter((c) => c.situacao === 'vencida')).toEqual([])
  })

  test('feita antes do mes previsto, o previsto antigo some', () => {
    // A SMW0B96 estava prevista para fevereiro e foi feita em janeiro.
    const cal = calendarioDaPlaca(de('SMW0B96'), [{ mes: 1, km: 126000 }])
    expect(cal.celulas.map((c) => [c.mes, c.situacao])).toEqual([
      [1, 'realizado'],
      [6, 'previsto'],
      [11, 'previsto'],
    ])
  })

  test('feita sem km no registro, o proximo parte do km estimado do mes', () => {
    const cal = calendarioDaPlaca(de('SMQ2I80'), [{ mes: 1, km: null }])
    expect(cal.celulas[0]).toEqual({ mes: 1, situacao: 'realizado', km: null })
    expect(cal.celulas[1]?.mes).toBe(7)
    expect(cal.celulas[1]?.km).toBe(Math.round(60596 + 3400 * 0.5 + 3400 * 6))
  })

  test('feita no fim do ano, o proximo cai em 2028', () => {
    const cal = calendarioDaPlaca(de('PTT0004'), [{ mes: 11, km: 390000 }])
    expect(cal.celulas.map((c) => c.mes)).toEqual([11])
    expect(cal.depoisDe2027.ano).toBe(2028)
  })
})

describe('entrada ruim nao quebra o calendario', () => {
  test('mes fora de 1 a 12 nos lancamentos e ignorado', () => {
    const base = meses('SMO2J13')
    expect(meses('SMO2J13', [{ mes: 0, km: 1 }, { mes: 13, km: 1 }, { mes: 2.5, km: 1 }])).toEqual(base)
  })

  test('ritmo zero cai no prazo em meses, sem dividir por zero', () => {
    const regra = de('PTT0004').regra
    expect(mesesAteOProximo(regra, 0)).toBe(6)
    expect(mesesAteOProximo(regra, -5)).toBe(6)
  })

  test('nunca marca o proximo servico no mesmo mes', () => {
    expect(mesesAteOProximo({ km: 1000, meses: 8, rotulo: '' }, 9000)).toBe(1)
  })

  test('data de outro ano ou sem formato nao vira coluna de 2027', () => {
    expect(mesDe2027('2027-03-15')).toBe(3)
    expect(mesDe2027('2026-12-31')).toBeNull()
    expect(mesDe2027('2028-01-02')).toBeNull()
    expect(mesDe2027('15/03/2027')).toBeNull()
    expect(mesDe2027('2027-13-01')).toBeNull()
    expect(mesDe2027(null)).toBeNull()
  })
})

describe('o calendario da Imperatriz', () => {
  const itz = (placa: string, feitas: Array<{ mes: number; km: number | null }> = []) => {
    const p = PLANO_2027_IMPERATRIZ.find((x) => x.placa === placa)
    if (p === undefined) throw new Error(`placa fora do plano: ${placa}`)
    return calendarioDaPlaca(p, feitas)
  }

  test('cada base tem o seu plano e base sem plano fica vazia', () => {
    expect(planoDaBase('Raposa')).toBe(PLANO_2027_RAPOSA)
    expect(planoDaBase('Imperatriz')).toBe(PLANO_2027_IMPERATRIZ)
    expect(planoDaBase('Outra')).toEqual([])
    expect(planoDaBase('')).toEqual([])
  })

  test('os Cargo, a SND9C34 e a SMR2H61 ja saem vencidos em janeiro', () => {
    for (const placa of ['NXD4H26', 'NXB2H55', 'SND9C34', 'SMR2H61']) {
      expect(itz(placa).celulas[0]).toMatchObject({ mes: 1, situacao: 'vencida' })
    }
  })

  test('DMG9D41 e ROW4J37 ainda estao em dia: previsto, nao vencida', () => {
    expect(itz('DMG9D41').celulas[0]).toMatchObject({ mes: 1, situacao: 'previsto' })
    expect(itz('ROW4J37').celulas[0]).toMatchObject({ mes: 2, situacao: 'previsto' })
  })

  test('o Cargo, que roda uns 5.800 km por mes, repete a cada 3 meses (limite de 18.000 km)', () => {
    expect(itz('NXD4H26').celulas.map((c) => c.mes)).toEqual([1, 4, 7, 10])
    expect(mesesAteOProximo(PLANO_2027_IMPERATRIZ[0]!.regra, 5760)).toBe(3)
  })

  test('nenhum intervalo planejado passa do limite de km do fabricante com folga de 2,5%', () => {
    for (const p of PLANO_2027_IMPERATRIZ) {
      expect(mesesAteOProximo(p.regra, p.ritmo) * p.ritmo).toBeLessThanOrEqual(p.regra.km * 1.025)
    }
  })

  test('a carga da oficina soma cinco motores em janeiro, julho e outubro', () => {
    const carga = cargaPorMes(PLANO_2027_IMPERATRIZ.map((p) => calendarioDaPlaca(p)))
    expect(carga).toEqual([5, 1, 1, 4, 1, 1, 5, 0, 1, 5, 1, 0])
  })

  test('preventiva de motor lancada em janeiro vira feita e o proximo sai dela', () => {
    const cal = itz('NXD4H26', [{ mes: 1, km: 601000 }])
    expect(cal.celulas[0]).toMatchObject({ mes: 1, situacao: 'realizado', km: 601000 })
    expect(cal.celulas[1]).toMatchObject({ mes: 4, situacao: 'previsto' })
  })

  test('falha: mes invalido e ritmo zero nao quebram o calendario', () => {
    expect(itz('NXB2H55', [{ mes: 0, km: 1 }, { mes: 13, km: 1 }]).celulas[0]).toMatchObject({ situacao: 'vencida' })
    const semRitmo = { ...PLANO_2027_IMPERATRIZ[0]!, ritmo: 0 }
    expect(calendarioDaPlaca(semRitmo).celulas.length).toBeGreaterThan(0)
  })
})

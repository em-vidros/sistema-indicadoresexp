import { describe, expect, test } from 'bun:test'
import {
  inicioDoRecorte,
  percentualPrevisto,
  precoMedioDoLitro,
  preverCusto,
} from '../src/js/previsao-custo.ts'

const viagem = (km: number | null, combustivel: number, diarias: number, carga = 10000) =>
  ({ data: '2026-12-01', rota: 'R', placa: 'AAA0000', km, combustivel, diarias, carga })

describe('previsao de custo de rota', () => {
  test('media, menor, maior e custo por km', () => {
    const p = preverCusto([viagem(400, 800, 100, 20000), viagem(600, 1200, 100, 30000)])
    expect(p).toMatchObject({
      viagens: 2, ignoradas: 0, custo: 1100, custoMenor: 900, custoMaior: 1300,
      combustivel: 1000, diarias: 100, km: 500, custoPorKm: 2.2, cargaMedia: 25000, precoCorrigido: false,
    })
  })

  test('o preco do litro corrige so o combustivel', () => {
    const p = preverCusto([viagem(500, 1000, 100)], { hoje: 6.6, medio: 6 })
    expect(p?.combustivel).toBeCloseTo(1100)
    expect(p?.custo).toBeCloseTo(1200)
    expect(p?.precoCorrigido).toBe(true)
  })

  test('sem preco medio de referencia o preco informado nao muda nada', () => {
    const p = preverCusto([viagem(500, 1000, 100)], { hoje: 9, medio: null })
    expect(p).toMatchObject({ custo: 1100, precoCorrigido: false })
  })

  test('falha: viagem em curso ou sem custo fica de fora e e contada', () => {
    const p = preverCusto([viagem(null, 500, 0), viagem(300, 0, 0), viagem(500, 1000, 0)])
    expect(p).toMatchObject({ viagens: 1, ignoradas: 2, custo: 1000 })
  })

  test('falha: rota sem historico nao inventa numero', () => {
    expect(preverCusto([])).toBeNull()
    expect(preverCusto([viagem(null, 0, 0)])).toBeNull()
  })

  test('preco medio do litro e o total sobre os litros, ignorando lancamento zerado', () => {
    const base = { data: '2026-12-01' }
    expect(precoMedioDoLitro([
      { ...base, litros: 100, valorTotal: 600 },
      { ...base, litros: 300, valorTotal: 1950 },
      { ...base, litros: 0, valorTotal: 50 },
    ])).toBeCloseTo(6.375)
    expect(precoMedioDoLitro([])).toBeNull()
  })

  test('percentual sobre a carga, e nulo sem carga', () => {
    expect(percentualPrevisto(840, 10000)).toBeCloseTo(8.4)
    expect(percentualPrevisto(840, 0)).toBeNull()
  })

  test('o recorte de meses atravessa o ano e respeita o fim do mes', () => {
    expect(inicioDoRecorte('2026-12-23', 3)).toBe('2026-09-23')
    expect(inicioDoRecorte('2027-02-10', 3)).toBe('2026-11-10')
    expect(inicioDoRecorte('2027-05-31', 3)).toBe('2027-02-28')
  })
})

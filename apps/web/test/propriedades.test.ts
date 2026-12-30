/**
 * Cada defeito ja consertado na tela, dito como regra que vale para qualquer entrada, e nao so
 * para o exemplo que apareceu. O que ainda falha esta em `contraexemplos.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test'
import fc from 'fast-check'
import { hojeISO } from '../src/app/data.ts'
import { agruparAbastecimentos } from '../src/dashboard/abastecimentos.ts'
import { erroDeNumero, lerDinheiro, lerNumero } from '../src/dashboard/digitado.ts'
import { diaMes, filtrarDados, indicadoresDeCusto, lerItem, pontualidadeDe, semanasDoGrafico } from '../src/dashboard/dominio.ts'
import { dataDoExcel, linhaDoExcel } from '../src/dashboard/excel-viagens.ts'
import { BASES, PERIODOS, consultaDe, ehMes, lerFiltros, mesAnterior } from '../src/dashboard/filtros.ts'
import type { Base, Periodo } from '../src/dashboard/filtros.ts'
import { alvoDoLink, iniciaisDe } from '../src/geist/texto.ts'
import {
  PLANO_2027_IMPERATRIZ, PLANO_2027_RAPOSA, calendarioDaPlaca, mesesAteOProximo,
} from '../src/js/calendario-preventiva.ts'
import { inicioDoRecorte, preverCusto } from '../src/js/previsao-custo.ts'
import type { Registro } from '../src/js/registros-api.ts'

const centavos = fc.integer({ min: 0, max: 999_999_999 })
const dia = fc.date({ min: new Date('2020-01-01'), max: new Date('2099-12-31'), noInvalidDate: true })
  .map((d) => d.toISOString().slice(0, 10))
const mes = dia.map((d) => d.slice(0, 7))
const soma = (ns: readonly number[]) => ns.reduce((s, n) => s + n, 0)

describe('numero digitado', () => {
  // `1.500` virava 1,5 e `1.234,56` virava zero.
  test('o que o pt-BR escreve volta igual, com e sem milhar, com e sem R$', () => {
    fc.assert(fc.property(centavos, fc.boolean(), fc.constantFrom('', 'R$ '), (c, useGrouping, prefixo) => {
      const escrito = prefixo + (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, useGrouping })
      expect(lerNumero(escrito)).toBe(c / 100)
      expect(lerDinheiro(escrito)).toBe(c / 100)
      expect(erroDeNumero([['Valor', escrito]])).toBeNull()
    }))
  })

  // O valor por litro tem tres casas, e `5.899` era lido como 5.899 reais.
  test('valor por litro com ponto ou virgula e o mesmo numero', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 99_999 }), (milesimos) => {
      const ponto = (milesimos / 1000).toFixed(3)
      expect(lerNumero(ponto, { milhar: false })).toBe(milesimos / 1000)
      expect(lerNumero(ponto.replace('.', ','), { milhar: false })).toBe(milesimos / 1000)
    }))
  })

  // `1,683,65` virava zero, e o aviso nao dizia qual campo estava errado.
  test('duas virgulas sao recusadas, e a frase traz o campo e o que foi digitado', () => {
    fc.assert(fc.property(fc.nat(9999), fc.nat(999), fc.nat(99), (a, b, c) => {
      const texto = `${a},${b},${c}`
      expect(lerDinheiro(texto)).toBeNull()
      const frase = erroDeNumero([['Certo', '10'], ['Diárias', texto]])
      expect(frase).toContain('Diárias')
      expect(frase).toContain(texto)
    }))
  })

  test('qualquer texto vira numero finito, nunca NaN', () => {
    fc.assert(fc.property(fc.string(), (texto) => expect(Number.isFinite(lerNumero(texto))).toBe(true)))
  })
})

describe('datas', () => {
  test('hoje e o dia do relogio da pessoa', () => {
    const dois = (n: number) => String(n).padStart(2, '0')
    fc.assert(fc.property(fc.integer({ min: 2020, max: 2099 }), fc.nat(11), fc.integer({ min: 1, max: 28 }), fc.nat(23), (a, m, d, h) => {
      expect(hojeISO(new Date(a, m, d, h))).toBe(`${a}-${dois(m + 1)}-${dois(d)}`)
    }))
  })

  test('dia e mes saem do texto, e a data do Excel e a meia-noite UTC do mesmo dia', () => {
    fc.assert(fc.property(dia, (d) => {
      expect(diaMes(d)).toBe(`${d.slice(8)}/${d.slice(5, 7)}`)
      expect((dataDoExcel(d) as { value: Date }).value.toISOString()).toBe(`${d}T00:00:00.000Z`)
    }))
  })

  test('mes escolhido traz exatamente os registros daquele mes', () => {
    fc.assert(fc.property(fc.array(dia), mes, (dias, alvo) => {
      const itens = dias.map((data_saida) => lerItem({ tipo: 'viagem', base: 'Raposa', data_saida }))
      expect(filtrarDados(itens, 'todas', 'semana', alvo)).toHaveLength(dias.filter((d) => d.startsWith(alvo)).length)
    }))
  })

  test('o mes anterior e um mes valido, um a menos', () => {
    fc.assert(fc.property(mes, (m) => {
      const anterior = mesAnterior(m)
      expect(ehMes(anterior)).toBe(true)
      expect(inicioDoRecorte(`${m}-01`, 1)).toBe(`${anterior}-01`)
    }))
  })

  test('o recorte de N meses comeca num dia que existe, N meses antes', () => {
    const meses = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7))
    fc.assert(fc.property(dia, fc.nat(60), (hoje, n) => {
      const inicio = inicioDoRecorte(hoje, n)
      expect(new Date(`${inicio}T00:00:00Z`).toISOString().slice(0, 10)).toBe(inicio)
      expect(meses(hoje) - meses(inicio)).toBe(n)
    }))
  })
})

// A viagem de segunda sumia de "Esta semana" e a do dia 1 de "Este mes", porque a data pura era
// lida em UTC. O calendario esperado e refeito aqui so com UTC, sem passar pelo fuso da tela.
describe('periodos do painel no fuso da pessoa', () => {
  const fusoAntes = process.env['TZ']
  beforeEach(() => {
    process.env['TZ'] = 'America/Fortaleza'
  })
  afterEach(() => {
    setSystemTime()
    process.env['TZ'] = fusoAntes ?? 'UTC'
  })

  const DIA = 86_400_000
  const mais = (d: string, n: number) => new Date(Date.parse(d) + n * DIA).toISOString().slice(0, 10)
  const segundaDe = (d: string) => mais(d, -((new Date(d).getUTCDay() + 6) % 7))
  const viagemDe = (data_saida: string) => lerItem({ tipo: 'viagem', base: 'Raposa', data_saida, valor_carga: 100, custo_viagem: 10 })
  /** Um hoje, a hora local dele e uma viagem ate 40 dias para cada lado. */
  const caso = fc.tuple(dia, fc.nat(23), fc.integer({ min: -40, max: 40 }))
  const relogio = (hoje: string, hora: number) => setSystemTime(new Date(`${hoje}T${String(hora).padStart(2, '0')}:30:00-03:00`))

  test('cada periodo comeca no seu primeiro dia, a qualquer hora', () => {
    fc.assert(fc.property(caso, ([hoje, hora, delta]) => {
      relogio(hoje, hora)
      const d = mais(hoje, delta)
      const entra = (p: Periodo) => filtrarDados([viagemDe(d)], 'todas', p).length === 1
      const segunda = segundaDe(hoje)
      expect(entra('semana')).toBe(d >= segunda)
      expect(entra('ultima_semana')).toBe(d >= mais(segunda, -7) && d < segunda)
      expect(entra('mes')).toBe(d >= `${hoje.slice(0, 7)}-01`)
    }), { numRuns: 1000 })
  })

  test('o grafico poe a viagem na semana dela, e em nenhuma outra', () => {
    fc.assert(fc.property(caso, ([hoje, hora, delta]) => {
      relogio(hoje, hora)
      const d = mais(hoje, delta)
      const atras = (Date.parse(segundaDe(hoje)) - Date.parse(segundaDe(d))) / DIA / 7
      const semanas = semanasDoGrafico([viagemDe(d)])
      expect(semanas.flatMap((s, i) => (s.pct === null ? [] : [7 - i]))).toEqual(atras >= 0 && atras < 8 ? [atras] : [])
    }), { numRuns: 500 })
  })

  test('registro sem data propria vale pelo dia local do instante em que entrou', () => {
    relogio('2026-09-16', 12)
    const doInstante = (registrado_em: string) => filtrarDados([lerItem({ tipo: 'viagem', base: 'Raposa', registrado_em })], 'todas', 'semana')
    expect(doInstante('2026-09-14T03:00:00.000Z')).toHaveLength(1)
    expect(doInstante('2026-09-14T02:59:00.000Z')).toHaveLength(0)
  })
})

describe('filtros na URL', () => {
  test('ler o que se escreveu devolve o mesmo filtro', () => {
    const chaves = <K extends string>(o: Readonly<Record<K, unknown>>) => fc.constantFrom(...(Object.keys(o) as K[]))
    fc.assert(fc.property(chaves<Base>(BASES), chaves<Periodo>(PERIODOS), fc.option(mes), (base, periodo, m) => {
      const filtros = { base, periodo, mes: m }
      const lido = lerFiltros(consultaDe(filtros))
      expect(lido.base).toBe(base)
      expect(lido.mes).toBe(m)
      if (m === null) expect(lido.periodo).toBe(periodo)
    }))
  })

  test('query qualquer cai em filtro que se escreve e se le igual', () => {
    fc.assert(fc.property(fc.string(), fc.string(), fc.string(), (base, periodo, m) => {
      const lido = lerFiltros(new URLSearchParams({ base, periodo, mes: m }).toString())
      expect(lerFiltros(consultaDe(lido))).toEqual(lido)
    }))
  })
})

describe('texto na tela', () => {
  // "Livia (Admin)" saia "L(".
  test('as iniciais so tem letra, seja qual for o nome', () => {
    fc.assert(fc.property(fc.array(fc.constantFrom('Livia', '(Admin)', 'ana', '2º', '-', 'Érica', 'de')), (partes) => {
      expect(iniciaisDe(partes.join(' '))).toMatch(/^(\p{L}{1,2}|·)$/u)
    }))
  })

  // Link relativo que nao e PDF abria um iframe que nunca terminava de carregar.
  test('caminho da casa sai da raiz e so .pdf entra no iframe; outra origem nunca entra', () => {
    fc.assert(fc.property(fc.webPath(), fc.constantFrom('.pdf', '.PDF', '.docx', '/x'), (caminho, fim) => {
      const alvo = alvoDoLink(`docs${caminho}${fim}`)
      expect(alvo.endereco).toBe(`/docs${caminho}${fim}`)
      expect(alvo.tipo).toBe(fim.toLowerCase() === '.pdf' ? 'pdf' : 'link')
    }))
    fc.assert(fc.property(fc.webUrl(), (url) => {
      expect(alvoDoLink(`${url}/a.pdf`)).toEqual({ tipo: 'link', endereco: `${url}/a.pdf` })
    }))
  })
})

describe('indicadores', () => {
  const viagem = fc.record({
    tipo: fc.constant('viagem'), base: fc.constant('Raposa'), data_saida: dia, rota: fc.constantFrom('A', 'B'),
    veiculo: fc.constantFrom('AAA1A11', 'BBB2B22'), km_rodados: fc.nat(5000), m2: fc.nat(500),
    combustivel: fc.nat(5000), diarias: fc.nat(900), valor_carga: fc.integer({ min: 1, max: 90_000 }),
  }).map((v) => ({ ...v, custo_viagem: v.combustivel + v.diarias }))

  test('atraso classifica sem buraco nem sobreposicao, com 15 minutos dos dois lados', () => {
    fc.assert(fc.property(fc.integer({ min: -60, max: 60 }), (atraso_min) => {
      expect(pontualidadeDe({ tipo: 'viagem', base: '', atraso_min }))
        .toBe(atraso_min > 15 ? 'atrasado' : atraso_min < -15 ? 'adiantado' : 'no_prazo')
    }))
  })

  // Viagem em curso entrava com custo e sem km, e puxava o custo por km para cima.
  test('viagem sem km e sem m² nao muda o custo por km nem por m²', () => {
    fc.assert(fc.property(fc.array(viagem), viagem, (lista, extra) => {
      const antes = indicadoresDeCusto(lista.map((v) => lerItem(v)))
      const depois = indicadoresDeCusto([...lista, { ...extra, km_rodados: 0, m2: 0 }].map((v) => lerItem(v)))
      expect(depois.custoPorKm).toBe(antes.custoPorKm)
      expect(depois.custoPorM2).toBe(antes.custoPorM2)
    }))
  })

  test('campo que nao foi preenchido sai vazio no Excel, e nao zero', () => {
    fc.assert(fc.property(viagem, fc.subarray(['m2', 'peso_kg', 'litros', 'vl_litro', 'atraso_min']), (v, faltam) => {
      const r: Registro = { ...v, m2: 1, peso_kg: 1, litros: 1, vl_litro: 1, atraso_min: 1 }
      for (const campo of faltam) r[campo] = null
      const item = lerItem(r)
      if (item.tipo !== 'viagem') throw new Error('nao leu viagem')
      expect(linhaDoExcel(item).slice(18, 23).filter((celula) => celula === null)).toHaveLength(faltam.length)
    }))
  })

  // Ate 3 postos por viagem: a tela contava so o primeiro.
  test('agrupar as paradas nao perde nem inventa litro ou real', () => {
    const parada = fc.record({ abastecimento_id: fc.constantFrom('a', 'b', 'c'), litros: fc.nat(900), valor_total: fc.nat(9000) })
    fc.assert(fc.property(fc.array(parada), (paradas) => {
      const linhas = agruparAbastecimentos(paradas.map((p) => lerItem({ tipo: 'abastecimento', base: 'Raposa', ...p })), [])
      expect(soma(linhas.map((l) => l.litros))).toBe(soma(paradas.map((p) => p.litros)))
      expect(soma(linhas.map((l) => l.total))).toBe(soma(paradas.map((p) => p.valor_total)))
      expect(linhas).toHaveLength(new Set(paradas.map((p) => p.abastecimento_id)).size)
    }))
  })

  test('a previsao fica entre a viagem mais barata e a mais cara', () => {
    fc.assert(fc.property(fc.array(viagem), (lista) => {
      const p = preverCusto(lista.map((v) => ({
        data: '', rota: 'A', placa: '', km: v.km_rodados, combustivel: v.combustivel, diarias: v.diarias, carga: v.valor_carga,
      })))
      if (p === null) return
      expect(p.custo).toBeGreaterThanOrEqual(p.custoMenor - 1e-6)
      expect(p.custo).toBeLessThanOrEqual(p.custoMaior + 1e-6)
      expect(p.viagens + p.ignoradas).toBe(lista.length)
    }))
  })
})

describe('calendario da preventiva', () => {
  test('o proximo servico respeita prazo e km, para qualquer regra e ritmo', () => {
    fc.assert(fc.property(fc.integer({ min: 1, max: 60_000 }), fc.integer({ min: 1, max: 24 }), fc.integer({ min: 1, max: 20_000 }), (km, meses, ritmo) => {
      const passo = mesesAteOProximo({ km, meses, rotulo: '' }, ritmo)
      expect(passo).toBeGreaterThanOrEqual(1)
      expect(passo).toBeLessThanOrEqual(meses)
      if (passo > 1) expect(passo * ritmo).toBeLessThanOrEqual(km * 1.025)
    }))
  })

  test('cada mes aparece uma vez, em ordem, e o seguinte cai depois de 2027', () => {
    const realizadas = fc.array(fc.record({ mes: fc.integer({ min: 1, max: 12 }), km: fc.option(fc.nat(900_000)) }))
    fc.assert(fc.property(fc.constantFrom(...PLANO_2027_RAPOSA, ...PLANO_2027_IMPERATRIZ), realizadas, (placa, feitas) => {
      const c = calendarioDaPlaca(placa, feitas)
      const meses = c.celulas.map((x) => x.mes)
      expect(meses).toEqual([...new Set(meses)].sort((a, b) => a - b))
      expect(c.depoisDe2027.ano).toBeGreaterThan(2027)
    }))
  })
})

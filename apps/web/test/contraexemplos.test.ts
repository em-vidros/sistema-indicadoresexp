/**
 * Regras que o codigo parece prometer e nao cumpre. `test.failing` passa enquanto o defeito
 * existe e reprova no dia do conserto: ai o teste perde o `.failing` e vira regra.
 */
import { afterEach, beforeEach, expect, setSystemTime, test } from 'bun:test'
import { filtrarDados, kmDaViagem, lerItem, semanasDoGrafico } from '../src/dashboard/dominio.ts'

const fusoAntes = process.env['TZ']
beforeEach(() => {
  process.env['TZ'] = 'America/Fortaleza'
})
afterEach(() => {
  setSystemTime()
  process.env['TZ'] = fusoAntes ?? 'UTC'
})

const viagemDe = (data_saida: string) =>
  lerItem({ tipo: 'viagem', base: 'Raposa', data_saida, valor_carga: 100, custo_viagem: 10 })

// `new Date('2026-09-14')` e meia-noite em UTC, ou 21h de domingo no Brasil.
test.failing('a viagem de segunda-feira entra na semana que comeca nela', () => {
  setSystemTime(new Date('2026-09-16T12:00:00-03:00'))
  expect(filtrarDados([viagemDe('2026-09-14')], 'todas', 'semana')).toHaveLength(1)
})

test.failing('a viagem do dia 1 entra em "este mes"', () => {
  setSystemTime(new Date('2026-09-16T12:00:00-03:00'))
  expect(filtrarDados([viagemDe('2026-09-01')], 'todas', 'mes')).toHaveLength(1)
})

test.failing('o grafico conta a viagem de segunda na semana dela', () => {
  setSystemTime(new Date('2026-09-16T12:00:00-03:00'))
  expect(semanasDoGrafico([viagemDe('2026-09-14')]).at(-1)!.pct).toBe(10)
})

// O banco devolve `km_rodados` nulo nesse caso, e a tela refaz a conta sem olhar o sinal.
test.failing('km rodado nunca e negativo', () => {
  expect(kmDaViagem({ tipo: 'viagem', base: 'Raposa', km_rodados: null, km_saida: 1000, km_chegada: 900 }) ?? 0).toBeGreaterThanOrEqual(0)
})

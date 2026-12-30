import { expect, test } from 'bun:test'
import fc from 'fast-check'
import { ehDataValida, ehHoraValida } from '../../src/index.ts'

const dois = (n: number) => String(n).padStart(2, '0')

// 2026-02-31 passava pela forma, o Postgres recusava e a pessoa via um 500.
test('data valida e exatamente a que o calendario devolve igual', () => {
  fc.assert(
    fc.property(fc.integer({ min: 1000, max: 9999 }), fc.integer({ min: 0, max: 19 }), fc.integer({ min: 0, max: 39 }), (ano, mes, dia) => {
      const texto = `${ano}-${dois(mes)}-${dois(dia)}`
      const volta = new Date(Date.UTC(ano, mes - 1, dia)).toISOString().slice(0, 10)
      expect(ehDataValida(texto)).toBe(volta === texto)
    }),
    { numRuns: 2000 },
  )
})

test('hora valida e exatamente HH:MM entre 00:00 e 23:59', () => {
  for (let h = 0; h < 100; h++) {
    for (let m = 0; m < 100; m++) expect(ehHoraValida(`${dois(h)}:${dois(m)}`)).toBe(h < 24 && m < 60)
  }
})

test('texto qualquer nunca passa sem ter a forma', () => {
  fc.assert(
    fc.property(fc.string(), (texto) => {
      if (ehDataValida(texto)) expect(texto).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      if (ehHoraValida(texto)) expect(texto).toMatch(/^\d{2}:\d{2}$/)
    }),
  )
})

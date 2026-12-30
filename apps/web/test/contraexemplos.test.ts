/**
 * Regras que o codigo parece prometer e nao cumpre. `test.failing` passa enquanto o defeito
 * existe e reprova no dia do conserto: ai o teste perde o `.failing` e vira regra.
 */
import { expect, test } from 'bun:test'
import { kmDaViagem } from '../src/dashboard/dominio.ts'

// O banco devolve `km_rodados` nulo nesse caso, e a tela refaz a conta sem olhar o sinal.
test.failing('km rodado nunca e negativo', () => {
  expect(kmDaViagem({ tipo: 'viagem', base: 'Raposa', km_rodados: null, km_saida: 1000, km_chegada: 900 }) ?? 0).toBeGreaterThanOrEqual(0)
})

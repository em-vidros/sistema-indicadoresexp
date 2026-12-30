const FORMATO_DATA = /^(\d{4})-(\d{2})-(\d{2})$/
const FORMATO_HORA = /^([01]\d|2[0-3]):([0-5]\d)$/

function diasNoMes(ano: number, mes: number): number {
  if (mes === 2) return (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0 ? 29 : 28
  return mes === 4 || mes === 6 || mes === 9 || mes === 11 ? 30 : 31
}

/**
 * A data existe no calendario, e nao so tem a forma de uma. `2026-02-31` casa com o
 * formato e o Postgres a recusa com 22008, que chegava ao cliente como 500.
 */
export function ehDataValida(bruto: string): boolean {
  const casou = FORMATO_DATA.exec(bruto)
  if (casou === null) return false
  const [ano, mes, dia] = casou.slice(1).map(Number) as [number, number, number]
  return mes >= 1 && mes <= 12 && dia >= 1 && dia <= diasNoMes(ano, mes)
}

/** O par do `ehDataValida`, para as colunas `time`. */
export const ehHoraValida = (bruto: string): boolean => FORMATO_HORA.test(bruto)

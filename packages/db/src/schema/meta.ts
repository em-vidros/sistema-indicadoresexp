import { sql } from 'drizzle-orm'
import { check, numeric, pgEnum, pgTable, text } from 'drizzle-orm/pg-core'

export const direcaoMeta = pgEnum('direcao_meta', ['menor_melhor', 'maior_melhor'])

export const meta = pgTable(
  'meta',
  {
    chave: text('chave').primaryKey(),
    direcao: direcaoMeta('direcao').notNull(),
    limiteOk: numeric('limite_ok', { precision: 12, scale: 4 }).notNull(),
    limiteAtencao: numeric('limite_atencao', { precision: 12, scale: 4 }),
  },
  // Sem isto, ('custo_carga','menor_melhor', 9, 7) entrava: todo valor que
  // passa de 7 ja passou de 9 e a faixa amarela some. Nulo continua valido, porque o
  // percentual de atraso so tem duas faixas.
  (t) => [
    check(
      'meta_limite_ck',
      sql`${t.limiteAtencao} IS NULL
          OR (${t.direcao} = 'menor_melhor' AND ${t.limiteAtencao} >= ${t.limiteOk})
          OR (${t.direcao} = 'maior_melhor' AND ${t.limiteAtencao} <= ${t.limiteOk})`,
    ),
  ],
)

export const parametro = pgTable('parametro', {
  chave: text('chave').primaryKey(),
  valor: numeric('valor', { precision: 12, scale: 4 }).notNull(),
  descricao: text('descricao').notNull(),
})

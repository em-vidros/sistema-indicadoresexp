/**
 * As migracoes usam a conexao direta, nao a pooled: o PgBouncer em modo transacao
 * troca de conexao a cada statement e nao sustenta DDL em transacao.
 */
import { fileURLToPath } from 'node:url'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import { urlMigracao } from './env.ts'

export async function migrar(url: string): Promise<void> {
  const sql = postgres(url, { max: 1, onnotice: () => {} })
  try {
    await migrate(drizzle(sql), {
      migrationsFolder: fileURLToPath(new URL('./migrations', import.meta.url)),
    })
  } finally {
    await sql.end()
  }
}

if (import.meta.main) {
  await migrar(urlMigracao())
  console.log('migracoes aplicadas')
}

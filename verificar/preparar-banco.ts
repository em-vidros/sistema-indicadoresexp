/**
 * Um banco descartavel por processo de teste, migrado e semeado do zero. Assim
 * `bun test --parallel` nao divide estado e o banco de desenvolvimento fica intocado.
 *
 * O seed de producao cria duas pessoas sem senha, que cada uma escolhe pelo convite.
 * A suite entra como quatro, com as senhas das `SENHA_*` do ambiente.
 */
import { ISSUER_SENHA, PROVEDOR_SENHA, criarAuth, hasherDe } from '../packages/auth/src/index.ts'
import { criarDb, emailDe, exigir, idDeUsuario } from '../packages/db/src/index.ts'
import { migrar } from '../packages/db/src/migrar.ts'
import { semear } from '../packages/db/src/seed.ts'

const LOGINS = [
  { usuario: 'livia', nome: 'Livia (Admin)', papel: 'admin', base: null },
  { usuario: 'andreina', nome: 'Andreina', papel: 'operador', base: 'Raposa' },
  { usuario: 'lucascunha', nome: 'Lucas Cunha', papel: 'operador', base: 'Imperatriz' },
  { usuario: 'belem', nome: 'Belém', papel: 'operador', base: 'Belém' },
] as const

export async function prepararBanco(servidor: string, url: string): Promise<void> {
  const nome = new URL(url).pathname.slice(1)
  const raiz = criarDb(servidor, { max: 1 })
  await raiz.sql`drop database if exists ${raiz.sql(nome)} with (force)`
  await raiz.sql`create database ${raiz.sql(nome)}`
  await raiz.sql.end()
  await migrar(url)

  const { db, sql } = criarDb(url, { max: 4 })
  try {
    const { hash } = await hasherDe(criarAuth(db))
    const [hashes] = await Promise.all([
      Promise.all(LOGINS.map((l) => hash(exigir(`SENHA_${l.usuario.toUpperCase()}`)))),
      semear(db, { provedorSenha: PROVEDOR_SENHA, issuerSenha: ISSUER_SENHA }),
    ])
    for (const [i, l] of LOGINS.entries()) {
      const id = idDeUsuario(l.usuario)
      await sql`
        insert into "user" (id, name, email, email_verified, papel, base_id)
        values (${id}, ${l.nome}, ${emailDe(l.usuario)}, true, ${l.papel},
                (select id from base where nome = ${l.base}))
        on conflict (id) do update set name = excluded.name`
      if (l.base) {
        await sql`insert into usuario_base select ${id}, id from base where nome = ${l.base}`
        await sql`insert into usuario_tipo select ${id}, unnest(enum_range(null::tipo_registro))`
      }
      await sql`delete from convite_senha where usuario_id = ${id}`
      await sql`
        insert into account (id, issuer, account_id, provider_id, user_id, password)
        values (${`acc_${l.usuario}`}, ${ISSUER_SENHA}, ${id}, ${PROVEDOR_SENHA}, ${id}, ${hashes[i]!})`
    }
  } finally {
    await sql.end()
  }
}

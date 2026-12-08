/**
 * A montagem das rotas, separada da criacao do banco e do better-auth.
 *
 * A separacao existe para o teste: ele monta o mesmo app contra suas proprias
 * instancias e chama `app.request(...)` sem abrir porta. Se a ordem das rotas
 * morasse no `index.ts`, o teste provaria outro app que nao o que roda.
 *
 * A ordem importa. O portao e a primeira coisa depois do que o chamador ja
 * registrou, e o `'*'` das paginas e a ultima: no Hono vence quem foi registrado
 * primeiro entre os que casam.
 */
import { Hono } from 'hono'
import type { ArmazenamentoArquivo } from '@ind/core'
import { documentos } from './documentos.ts'
import { responderFalha } from './falhas.ts'
import { paginas } from './paginas.ts'
import { type Ambiente, PAGINA_PADRAO, portao } from './portao.ts'
import { type Dependencias as DependenciasSessao, rotasSessao } from './rotas-sessao.ts'
import { rotasCadastro } from './rotas-cadastro.ts'
import { rotasIntegracoes } from './rotas-integracoes.ts'
import { rotasAbastecimentos } from './rotas-abastecimentos.ts'
import { rotasAtas } from './rotas-atas.ts'
import { rotasAtividades } from './rotas-atividades.ts'
import { rotasEstoquePneu } from './rotas-estoque-pneu.ts'
import { rotasDocumentos } from './rotas-documentos.ts'
import { rotasPreventiva } from './rotas-preventiva.ts'
import { rotasRegistros } from './rotas-registros.ts'
import { rotasUsuarios } from './rotas-usuarios.ts'

type Dependencias = DependenciasSessao & { arquivos: ArmazenamentoArquivo }

export function montarRotas(app: Hono<Ambiente>, deps: Dependencias): Hono<Ambiente> {
  app.use('*', portao(deps.auth))

  // O que subir sem tratamento vira frase (regra do banco violada, banco fora do ar) ou, no
  // que nao tem traducao, um codigo que tambem vai para o log. Ver `falhas.ts`.
  app.onError(responderFalha)

  // 200 com corpo fixo. Sem consulta ao banco: quem responde aqui e o processo, e
  // misturar as duas perguntas faz o health mentir sobre qual das duas caiu.
  app.get('/saude', (c) => c.json({ estado: 'ok' }))

  // O better-auth responde ao Request cru; o Hono so repassa. `basePath` da
  // instancia e '/api/auth', entao o prefixo aqui tem que ser o mesmo.
  app.on(['GET', 'POST'], '/api/auth/*', (c) => deps.auth.handler(c.req.raw))

  app.route('/api', rotasSessao(deps))
  app.route('/api', rotasCadastro(deps.db))
  app.route('/api', rotasUsuarios(deps))
  app.route('/api', rotasIntegracoes(deps.db))
  app.route('/api', rotasAtas(deps.db, deps.arquivos))
  app.route('/api', rotasDocumentos(deps.db, deps.arquivos))
  app.route('/api', rotasRegistros(deps.db))
  app.route('/api', rotasAbastecimentos(deps.db))
  app.route('/api', rotasPreventiva(deps.db))
  app.route('/api', rotasAtividades(deps.db))
  app.route('/api', rotasEstoquePneu(deps.db))

  app.get('/docs/*', documentos)

  // Era o que o `_redirects` do Netlify fazia com a raiz.
  app.get('/', (c) => c.redirect(PAGINA_PADRAO, 302))

  app.get('*', paginas)

  return app
}

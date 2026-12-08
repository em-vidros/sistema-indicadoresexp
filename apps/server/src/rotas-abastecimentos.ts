/**
 * Ligar um abastecimento avulso a uma viagem: as sugestoes e a confirmacao.
 *
 * O sistema so sugere (`GET .../viagens-provaveis`); quem liga e a pessoa, com um POST que
 * diz a viagem escolhida. As regras (mesma base, mesma placa, no maximo 3 paradas, combustivel
 * recalculado) moram em `packages/db`, na mesma transacao. Aqui so entra a validacao do pedido
 * e a traducao das recusas: 403 sem permissao, 404 quando o abastecimento ou a viagem nao
 * existem mais, 400 nas regras.
 */
import {
  type Db,
  RegistroAusente,
  RegistroInvalido,
  definirRotaDoAbastecimento,
  listarViagensParaEscolher,
  listarViagensProvaveis,
  vincularAbastecimentoAViagem,
} from '@ind/db'
import { type Context, Hono } from 'hono'
import { z } from 'zod'
import type { Ambiente } from './portao.ts'

const Id = z.string().uuid()
// `outraPlaca` e a confirmacao explicita para ligar a viagem de outro veiculo.
const Corpo = z.object({ viagemId: z.string().uuid(), outraPlaca: z.boolean().optional().default(false) })
const ConsultaDeViagens = z.object({
  placas: z.enum(['mesma', 'todas']).optional().default('mesma'),
  busca: z.string().trim().max(60).optional().default(''),
})
const CorpoDaRota = z.object({ rotaId: z.string().uuid().nullable() })

async function responder<T>(c: Context<Ambiente>, consulta: () => Promise<T>): Promise<Response> {
  try {
    return c.json(await consulta())
  } catch (falha) {
    if (falha instanceof RegistroAusente) return c.json({ erro: falha.message || 'não encontrado' }, 404)
    if (falha instanceof RegistroInvalido) {
      return c.json({ erro: falha.message }, falha.proibido ? 403 : 400)
    }
    throw falha
  }
}

export function rotasAbastecimentos(db: Db): Hono<Ambiente> {
  const rotas = new Hono<Ambiente>()

  rotas.get('/abastecimentos/:id/viagens-provaveis', async (c) => {
    const id = Id.safeParse(c.req.param('id'))
    if (!id.success) return c.json({ erro: 'entrada invalida' }, 400)
    return responder(c, async () => ({ viagens: await listarViagensProvaveis(db, c.get('usuarioId'), id.data) }))
  })

  // Para escolher qualquer viagem quando a sugestao nao serve: sem corte de data, com busca.
  rotas.get('/abastecimentos/:id/viagens', async (c) => {
    const id = Id.safeParse(c.req.param('id'))
    const consulta = ConsultaDeViagens.safeParse(c.req.query())
    if (!id.success || !consulta.success) return c.json({ erro: 'entrada invalida' }, 400)
    return responder(c, async () => ({
      viagens: await listarViagensParaEscolher(db, c.get('usuarioId'), id.data, {
        todasAsPlacas: consulta.data.placas === 'todas',
        busca: consulta.data.busca,
      }),
    }))
  })

  rotas.post('/abastecimentos/:id/vincular', async (c) => {
    const id = Id.safeParse(c.req.param('id'))
    const corpo = Corpo.safeParse(await c.req.json().catch(() => null))
    if (!id.success || !corpo.success) return c.json({ erro: 'entrada invalida' }, 400)
    return responder(c, () =>
      vincularAbastecimentoAViagem(db, c.get('usuarioId'), id.data, corpo.data.viagemId, corpo.data.outraPlaca)
    )
  })

  // `rotaId: null` tira a rota. A rota tem que ser da mesma base do abastecimento.
  rotas.post('/abastecimentos/:id/rota', async (c) => {
    const id = Id.safeParse(c.req.param('id'))
    const corpo = CorpoDaRota.safeParse(await c.req.json().catch(() => null))
    if (!id.success || !corpo.success) return c.json({ erro: 'entrada invalida' }, 400)
    return responder(c, () => definirRotaDoAbastecimento(db, c.get('usuarioId'), id.data, corpo.data.rotaId))
  })

  return rotas
}

import {
  type Db,
  FechamentoInvalido,
  RegistroAusente,
  RegistroInvalido,
  apagarRegistro,
  apagarRegistrosDoDia,
  atualizarRegistro,
  basesDaListagem,
  fecharMes,
  listarFechamentos,
  listarRegistros,
  reabrirMes,
  revisaoDosRegistros,
  salvarRegistros,
} from '@ind/db'
import { Hono } from 'hono'
import { z } from 'zod'
import { Data, DataOuNula, HoraOuNula, TextoOuNulo, mensagemDaEntrada } from './entrada.ts'
import { confereEtiqueta, etiquetaDe } from './etiqueta.ts'
import { erroDoBanco } from './falhas.ts'
import type { Ambiente } from './portao.ts'

/**
 * A chegada so e gravada inteira ou nao gravada: `salvarViagem` zera as tres
 * colunas quando falta uma delas, e o `viagem_chegada_ck` cobra isso no banco.
 * A ordem cronologica so vale para a chegada que de fato vai ser gravada.
 */
const chegadaCompleta = (v: { data_chegada: string | null; hora_chegada: string | null; km_chegada: number | null }) =>
  Boolean(v.data_chegada && v.hora_chegada && v.km_chegada !== null)

const Viagem = z.object({
  tipo: z.literal('viagem'),
  base: z.string().trim().min(1),
  data_saida: Data,
  hora_saida: HoraOuNula.optional().default(null),
  data_chegada: DataOuNula.optional().default(null),
  hora_prevista: HoraOuNula.optional().default(null),
  data_prevista: DataOuNula.optional().default(null),
  hora_chegada: HoraOuNula.optional().default(null),
  motorista: z.string().trim().min(1),
  veiculo: z.string().trim().min(1),
  rota: z.string().trim().min(1),
  km_saida: z.number().int().nonnegative(),
  km_chegada: z.number().int().nonnegative().nullable().optional().default(null),
  valor_carga: z.number().positive(),
  combustivel: z.number().nonnegative(),
  diarias: z.number().nonnegative(),
  m2: z.number().nonnegative(),
  peso_kg: z.number().nonnegative(),
  observacao: z.string().trim().max(2000),
  /**
   * O abastecimento embutido no lancamento de viagem, sem passar pela aba
   * Abastecimento. `litros` e `vl_litro` vem juntos ou nenhum dos dois -- o
   * `superRefine` abaixo cobra isso, porque o zod sozinho nao expressa "os dois
   * ou nenhum" entre dois campos opcionais.
   */
  litros: z.number().positive().nullable().optional().default(null),
  vl_litro: z.number().nonnegative().nullable().optional().default(null),
  posto: TextoOuNulo.refine((v) => v === null || v.length <= 240, 'posto: no máximo 240 caracteres')
    .optional()
    .default(null),
  /**
   * Varios abastecimentos na mesma viagem, um por posto (no maximo 3, que e o limite de
   * `abastecimento_parada_ordem_ck`). Quando vem preenchido vale no lugar dos tres campos
   * acima.
   */
  paradas: z.array(z.object({
    litros: z.number().positive(),
    vl_litro: z.number().nonnegative(),
    posto: z.string().trim().max(240),
    // Hodometro do abastecimento; `abastecimento_parada_nao_negativo_ck` recusa zero.
    km: z.number().int().positive().nullable().optional().default(null),
  })).max(3, 'no máximo 3 abastecimentos por viagem').nullable().optional().default(null),
})
  /**
   * O que os CHECK de `schema/registro.ts` dizem, dito onde da para responder 400.
   * Sem isto, `combustivel: 0` com `diarias: 0` era entrada valida para o zod, o
   * Postgres recusava no `viagem_custo_ck` e o erro subia cru como 500.
   *
   * Os outros CHECK da viagem ja estao cobertos campo a campo aqui em cima: o
   * `viagem_nao_negativo_ck` pelo `positive()` do `valor_carga` mais o
   * `nonnegative()` de km, combustivel, diarias, m2 e peso; o `viagem_chegada_ck`
   * pelo proprio `salvarViagem`, que so grava a chegada quando as tres partes
   * vieram.
   */
  .superRefine((entrada, contexto) => {
    // O custo zero (`combustivel + diarias <= 0`) nao e mais recusado aqui: a rota local
    // (SAO LUIS, lojas) nao tem diaria nem abastecimento. Quem recusa nas demais rotas e
    // `valoresDaViagem`, que enxerga `rota.local`, e responde 400 igual.
    // `viagem_previsao_ck`. Data prevista sem hora prevista nao da para comparar
    // instante com instante -- so sobraria o dia, e `atraso_min` ficaria mudo.
    if (entrada.data_prevista && !entrada.hora_prevista) {
      contexto.addIssue({
        code: 'custom',
        message: 'informe a hora prevista de chegada junto com a data prevista',
        path: ['data_prevista'],
      })
    }
    // `viagem_chegada_ordem_ck`. Com hora dos dois lados compara o instante,
    // porque a mesma data com hora menor tambem e invalida; com qualquer uma das
    // horas nula, compara so o dia. E a mesma regra do banco.
    if (chegadaCompleta(entrada)) {
      const comHora = Boolean(entrada.hora_saida)
      const saida = comHora ? `${entrada.data_saida} ${entrada.hora_saida}` : entrada.data_saida
      const chegada = comHora ? `${entrada.data_chegada} ${entrada.hora_chegada}` : entrada.data_chegada!
      if (chegada < saida) {
        contexto.addIssue({
          code: 'custom',
          message: 'a chegada não pode ser anterior à saída',
          path: ['data_chegada'],
        })
      }
    }
    // O abastecimento embutido so existe com os dois campos: so litros, ou so valor
    // por litro, nao da para gravar uma parada completa.
    if ((entrada.litros === null) !== (entrada.vl_litro === null)) {
      contexto.addIssue({
        code: 'custom',
        message: 'preencha os litros e o valor por litro do abastecimento desta viagem, ou deixe os dois em branco',
        path: ['litros'],
      })
    }
  })
const Abastecimento = z.object({
  tipo: z.literal('abastecimento'), base: z.string().trim().min(1),
  data: Data, placa: z.string().trim().min(1),
  motorista: z.string().trim().min(1),
  rota: z.string().trim().nullable().optional().default(null), litros: z.number().positive(),
  vl_litro: z.number().nonnegative(), km: z.number().int().positive().nullable().optional().default(null),
  posto: z.string().trim().max(240), slot: z.string().trim().nullable().optional().default(null),
  viagem_longa: z.boolean(),
})
// `manutencao_valor_ck` (valor >= 0) e `manutencao_odometro_ck` (odometro nulo ou
// maior que zero) ja estao ditos nos campos: `nonnegative()` e `positive()`.
const Manutencao = z.object({
  tipo: z.literal('manutencao'), base: z.string().trim().min(1),
  tipo_manutencao: z.enum(['preventiva', 'corretiva']),
  data_programada: DataOuNula.optional().default(null), data_entrada: Data,
  hora_entrada: HoraOuNula.optional().default(null), data_saida: DataOuNula.optional().default(null),
  hora_saida: HoraOuNula.optional().default(null), placa: z.string().trim().min(1),
  servico: z.string().trim().min(1), valor: z.number().nonnegative(),
  km_odometro: z.number().int().positive().nullable().optional().default(null),
  fornecedor: z.string().trim().max(240),
})
// `quebra_nao_negativo_ck` ja esta dito nos campos: expedido positivo, quebrado
// nao negativo.
const Quebra = z.object({
  tipo: z.literal('quebra'), base: z.string().trim().min(1),
  data: Data, m2_expedido: z.number().positive(),
  m2_quebrado: z.number().nonnegative(), observacao: z.string().trim().max(2000),
})
const Registro = z.discriminatedUnion('tipo', [Viagem, Abastecimento, Manutencao, Quebra])
const Corpo = z.object({ registros: z.array(Registro).min(1).max(100) })
  /**
   * `abastecimento_parada_ordem_ck` (ordem entre 1 e 3) e o unico CHECK que nao
   * cabe em um registro sozinho: a ordem da parada e a posicao dela dentro do
   * grupo que `salvarRegistros` monta, juntando os abastecimentos de viagem longa
   * com a mesma base, data, placa e rota. Quatro paradas no mesmo grupo geram
   * `ordem = 4`, que o banco recusa. Por isso a regra mora aqui, no corpo inteiro.
   *
   * O `abastecimento_parada_nao_negativo_ck` ja esta coberto no proprio registro,
   * por `litros` positivo, `vl_litro` nao negativo e `km` positivo ou nulo.
   */
  .superRefine((entrada, contexto) => {
    const porGrupo = new Map<string, number>()
    for (const registro of entrada.registros) {
      if (registro.tipo !== 'abastecimento' || !registro.viagem_longa) continue
      const chave = JSON.stringify([registro.base, registro.data, registro.placa, registro.rota])
      porGrupo.set(chave, (porGrupo.get(chave) ?? 0) + 1)
    }
    for (const paradas of porGrupo.values()) {
      if (paradas > 3) {
        contexto.addIssue({
          code: 'custom',
          message: 'viagem longa tem no máximo 3 paradas de abastecimento (saída, interior e chegada)',
          path: ['registros'],
        })
      }
    }
  })
/**
 * A edicao troca um lancamento so, pelo id que a leitura devolveu. Para o abastecimento
 * o id e o do abastecimento e o corpo traz o grupo inteiro de paradas, no maximo tres.
 */
const Edicao = z.object({ registros: z.array(Registro).min(1).max(3) }).superRefine((entrada, contexto) => {
  const tipos = new Set(entrada.registros.map((r) => r.tipo))
  if (tipos.size > 1) {
    contexto.addIssue({ code: 'custom', message: 'a edição troca um registro de um tipo só', path: ['registros'] })
  }
  if (entrada.registros.length > 1 && !tipos.has('abastecimento')) {
    contexto.addIssue({ code: 'custom', message: 'só o abastecimento tem mais de uma linha', path: ['registros'] })
  }
})
const IdDoRegistro = z.string().uuid()
const TipoDoRegistro = z.enum(['viagem', 'abastecimento', 'manutencao', 'quebra'])

const Limpeza = z.object({
  base: z.string().trim().min(1),
  data: Data,
})

/** `mes` aceita `YYYY-MM` ou `YYYY-MM-DD`; `fecharMes` reduz os dois ao primeiro dia. */
const Fechamento = z.object({
  base: z.string().trim().min(1),
  mes: z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/, 'mês inválido'),
})
const IdDoFechamento = z.string().uuid()

/**
 * A rede embaixo do espelhamento.
 *
 * O espelho no zod cobre o CHECK que se conhece hoje. CHECK novo no schema, ou
 * caminho que ninguem previu, voltaria a virar 500 -- e 500 diz ao cliente que o
 * defeito e nosso e que nao adianta ele mexer no que mandou.
 *
 * 23514 e violacao de CHECK, e violacao de CHECK quer dizer que o dado veio de
 * fora e o banco o recusou: quem tem que corrigir e o cliente, entao 400 e a
 * resposta certa mesmo quando a unica coisa que da para dizer e o nome da
 * constraint. Feio e verdadeiro vale mais que 500 e mudo.
 *
 * Nenhum outro codigo do Postgres muda de tratamento. Chave duplicada (23505),
 * tipo invalido, conexao caida: tudo continua subindo como 500, porque nada disso
 * o cliente resolve reescrevendo o corpo.
 */
function checkViolado(falha: unknown): string | null {
  const erro = erroDoBanco(falha)
  return erro?.code === '23514' ? (erro.constraint ?? 'sem nome') : null
}

export function rotasRegistros(db: Db): Hono<Ambiente> {
  const rotas = new Hono<Ambiente>()
  rotas.get('/registros', async (c) => {
    try {
      const base = c.req.query('base')
      // A revisao vem antes dos dados, nunca junto: ver `revisaoDosRegistros`.
      const [ids, revisao] = await Promise.all([
        basesDaListagem(db, c.get('usuarioId'), base),
        revisaoDosRegistros(db),
      ])
      const etag = etiquetaDe(ids, revisao)
      const cabecalhos = { 'cache-control': 'private, no-cache', etag }
      if (confereEtiqueta(c.req.header('if-none-match'), etag)) return c.body(null, 304, cabecalhos)
      return c.json(await listarRegistros(db, ids), 200, cabecalhos)
    } catch (falha) {
      if (falha instanceof RegistroInvalido) {
        return c.json({ erro: falha.message }, falha.proibido ? 403 : 400)
      }
      throw falha
    }
  })
  rotas.post('/registros', async (c) => {
    const entrada = Corpo.safeParse(await c.req.json().catch(() => null))
    if (!entrada.success) return c.json({ erro: mensagemDaEntrada(entrada.error, 'entrada inválida') }, 400)
    try {
      const salvas = await salvarRegistros(db, c.get('usuarioId'), entrada.data.registros)
      return c.json(salvas, 201)
    } catch (falha) {
      if (falha instanceof RegistroInvalido) {
        return c.json({ erro: falha.message }, falha.proibido ? 403 : 400)
      }
      const constraint = checkViolado(falha)
      if (constraint) {
        return c.json({ erro: `o banco recusou o lançamento pela regra ${constraint}; revise os valores enviados` }, 400)
      }
      throw falha
    }
  })

  rotas.put('/registros/:id', async (c) => {
    const id = IdDoRegistro.safeParse(c.req.param('id'))
    if (!id.success) return c.json({ erro: 'identificador inválido' }, 400)
    const entrada = Edicao.safeParse(await c.req.json().catch(() => null))
    if (!entrada.success) return c.json({ erro: mensagemDaEntrada(entrada.error, 'entrada inválida') }, 400)
    try {
      return c.json(await atualizarRegistro(db, c.get('usuarioId'), id.data, entrada.data.registros))
    } catch (falha) {
      if (falha instanceof RegistroAusente) return c.json({ erro: falha.message }, 404)
      if (falha instanceof RegistroInvalido) {
        return c.json({ erro: falha.message }, falha.proibido ? 403 : 400)
      }
      const constraint = checkViolado(falha)
      if (constraint) {
        return c.json({ erro: `o banco recusou o lançamento pela regra ${constraint}; revise os valores enviados` }, 400)
      }
      throw falha
    }
  })

  /** Apaga um lancamento so. No abastecimento o id e o do cabecalho do grupo de paradas. */
  rotas.delete('/registros/:tipo/:id', async (c) => {
    const tipo = TipoDoRegistro.safeParse(c.req.param('tipo'))
    const id = IdDoRegistro.safeParse(c.req.param('id'))
    if (!tipo.success || !id.success) return c.json({ erro: 'identificador inválido' }, 400)
    try {
      await apagarRegistro(db, c.get('usuarioId'), tipo.data, id.data)
      return c.body(null, 204)
    } catch (falha) {
      if (falha instanceof RegistroAusente) return c.json({ erro: falha.message }, 404)
      if (falha instanceof RegistroInvalido) {
        return c.json({ erro: falha.message }, falha.proibido ? 403 : 400)
      }
      throw falha
    }
  })

  /**
   * O "Limpar hoje" da tela. Base e data vem na query; o corpo JSON e aceito como
   * segunda forma porque `fetch('DELETE')` com corpo e o que a tela costuma
   * escrever, e uma das duas chegar vazia nao pode virar "apaguei tudo".
   */
  rotas.delete('/registros', async (c) => {
    const corpo = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
    const entrada = Limpeza.safeParse({
      base: c.req.query('base') ?? corpo?.['base'],
      data: c.req.query('data') ?? corpo?.['data'],
    })
    if (!entrada.success) {
      return c.json({ erro: mensagemDaEntrada(entrada.error, 'entrada inválida') }, 400)
    }
    try {
      return c.json(
        await apagarRegistrosDoDia(db, c.get('usuarioId'), entrada.data.base, entrada.data.data),
      )
    } catch (falha) {
      if (falha instanceof RegistroInvalido) {
        return c.json({ erro: falha.message }, falha.proibido ? 403 : 400)
      }
      throw falha
    }
  })

  /**
   * O fechamento mensal: quem ve todas as bases fecha e reabre um mes por base,
   * travando lancamento novo e edicao naquele mes. `GET` lista os meses fechados
   * das bases que a sessao alcanca, pra tela desenhar o cadeado sem perguntar
   * mes a mes.
   */
  rotas.get('/fechamentos', async (c) => {
    try {
      return c.json(await listarFechamentos(db, c.get('usuarioId')))
    } catch (falha) {
      if (falha instanceof FechamentoInvalido) return c.json({ erro: falha.message }, falha.status)
      throw falha
    }
  })
  rotas.post('/fechamentos', async (c) => {
    const entrada = Fechamento.safeParse(await c.req.json().catch(() => null))
    if (!entrada.success) return c.json({ erro: mensagemDaEntrada(entrada.error, 'entrada inválida') }, 400)
    try {
      const fechamento = await fecharMes(db, c.get('usuarioId'), entrada.data.base, entrada.data.mes)
      return c.json(fechamento, 201)
    } catch (falha) {
      if (falha instanceof FechamentoInvalido) return c.json({ erro: falha.message }, falha.status)
      throw falha
    }
  })
  rotas.delete('/fechamentos/:id', async (c) => {
    const id = IdDoFechamento.safeParse(c.req.param('id'))
    if (!id.success) return c.json({ erro: 'identificador inválido' }, 400)
    try {
      await reabrirMes(db, c.get('usuarioId'), id.data)
      return c.body(null, 204)
    } catch (falha) {
      if (falha instanceof FechamentoInvalido) return c.json({ erro: falha.message }, falha.status)
      throw falha
    }
  })

  return rotas
}

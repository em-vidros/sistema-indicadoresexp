import { and, desc, eq, gte, inArray, isNull, lte, lt, max, or, sql } from 'drizzle-orm'
import type { Db } from '../index.ts'
import { usuarioTipo } from '../schema/auth.ts'
import { base, colaborador, rota, veiculo } from '../schema/cadastro.ts'
import { itemPreventivo, tipoPreventivo } from '../schema/preventiva.ts'
import { abastecimento, abastecimentoParada, manutencao, quebra, viagem } from '../schema/registro.ts'
import { descreverRegistro, registrarAlteracao, registrarAtividade, registrarCriacao, registrarExclusao } from './atividades.ts'
import { diaMesDe } from './atividades-texto.ts'
import { mesEstaFechado } from './fechamento.ts'
import { lerPermissao } from './permissao.ts'

export class RegistroInvalido extends Error {
  constructor(message: string, readonly proibido = false) {
    super(message)
  }
}

/** O registro que a tela quer editar nao existe mais, ou ja foi apagado. */
export class RegistroAusente extends RegistroInvalido {
  constructor() {
    super('registro não encontrado')
  }
}

export type EntradaViagem = {
  tipo: 'viagem'
  base: string
  data_saida: string
  hora_saida: string | null
  data_chegada: string | null
  hora_prevista: string | null
  data_prevista: string | null
  hora_chegada: string | null
  motorista: string
  veiculo: string
  rota: string
  km_saida: number
  km_chegada: number | null
  valor_carga: number
  combustivel: number
  diarias: number
  m2: number
  peso_kg: number
  observacao: string
  /**
   * O abastecimento embutido no lancamento de viagem -- litros/vl_litro/posto
   * digitados ali mesmo, sem passar pela aba Abastecimento. `litros` e `vl_litro`
   * vem juntos ou nenhum dos dois; so com os dois presentes um `abastecimento`
   * nasce (ou se atualiza) vinculado a esta viagem por `viagemId`.
   */
  litros: number | null
  vl_litro: number | null
  posto: string | null
  /**
   * Varios abastecimentos na mesma viagem (ate 3, um por posto), cada um com os seus
   * litros, valor por litro e posto. Quando vem preenchido, vale no lugar dos tres campos
   * acima; vazio ou ausente, vale `litros`/`vl_litro`/`posto` como sempre valeu.
   */
  paradas?: ReadonlyArray<{ litros: number; vl_litro: number; posto: string; km?: number | null }> | null
}

export type EntradaAbastecimento = {
  tipo: 'abastecimento'
  base: string
  data: string
  placa: string
  motorista: string
  rota: string | null
  litros: number
  vl_litro: number
  km: number | null
  posto: string
  slot: string | null
  viagem_longa: boolean
}

export type EntradaManutencao = {
  tipo: 'manutencao'
  base: string
  tipo_manutencao: 'preventiva' | 'corretiva'
  data_programada: string | null
  data_entrada: string
  hora_entrada: string | null
  data_saida: string | null
  hora_saida: string | null
  placa: string
  servico: string
  valor: number
  km_odometro: number | null
  fornecedor: string
}

export type EntradaQuebra = {
  tipo: 'quebra'
  base: string
  data: string
  m2_expedido: number
  m2_quebrado: number
  observacao: string
}

export type EntradaRegistro = EntradaViagem | EntradaAbastecimento | EntradaManutencao | EntradaQuebra

export async function salvarViagem(db: Db, usuarioId: string, entrada: EntradaViagem) {
  return db.transaction((tx) => salvarViagemEm(tx, usuarioId, entrada))
}

type Escritor = Parameters<Parameters<Db['transaction']>[0]>[0]

async function valoresDaViagem(tx: Escritor, usuarioId: string, entrada: EntradaViagem) {
    const contexto = await contextoPermitido(tx, usuarioId, entrada.base, 'viagem', entrada.data_saida)
    const [veiculos, motoristas, rotas] = await Promise.all([
      tx
        .select({ id: veiculo.id })
        .from(veiculo)
        .where(and(eq(veiculo.placa, entrada.veiculo), eq(veiculo.baseId, contexto.baseId))),
      tx
        .select({ id: colaborador.id })
        .from(colaborador)
        .where(and(eq(colaborador.nome, entrada.motorista), eq(colaborador.baseId, contexto.baseId))),
      tx
        .select({ id: rota.id, local: rota.local })
        .from(rota)
        .where(and(eq(rota.nome, entrada.rota), eq(rota.baseId, contexto.baseId))),
    ])
    const veiculoId = veiculos[0]?.id
    const motoristaId = motoristas[0]?.id
    const rotaId = rotas[0]?.id
    if (!veiculoId || !motoristaId || !rotaId) throw new RegistroInvalido('cadastro inexistente')

    // Rota local (SAO LUIS, lojas) nao tem diaria nem abastecimento: o custo da viagem pode ser
    // zero. Nas demais, combustivel mais diarias tem que ser maior que zero, e quem recusa e
    // aqui, porque o banco nao tem mais o CHECK e nao enxerga `rota.local`.
    if (entrada.combustivel + entrada.diarias <= 0 && !rotas[0]?.local) {
      throw new RegistroInvalido('informe combustível ou diárias: a soma dos dois tem que ser maior que zero')
    }

    const chegadaCompleta = Boolean(entrada.data_chegada && entrada.hora_chegada && entrada.km_chegada !== null)
    return {
      baseId: contexto.baseId,
      veiculoId,
      motoristaId,
      rotaId,
      dataSaida: entrada.data_saida,
      horaSaida: entrada.hora_saida,
      dataPrevista: entrada.data_prevista,
      horaPrevista: entrada.hora_prevista,
      dataChegada: chegadaCompleta ? entrada.data_chegada : null,
      horaChegada: chegadaCompleta ? entrada.hora_chegada : null,
      kmSaida: entrada.km_saida,
      kmChegada: chegadaCompleta ? entrada.km_chegada : null,
      valorCarga: String(entrada.valor_carga),
      combustivel: String(entrada.combustivel),
      diarias: String(entrada.diarias),
      m2: String(entrada.m2),
      pesoKg: String(entrada.peso_kg),
      observacao: entrada.observacao,
    }
}

async function salvarViagemEm(tx: Escritor, usuarioId: string, entrada: EntradaViagem) {
    const valores = await valoresDaViagem(tx, usuarioId, entrada)
    const [salva] = await tx
      .insert(viagem)
      .values({ ...valores, criadoPor: usuarioId, atualizadoPor: usuarioId })
      .returning({ id: viagem.id })
    if (!salva) throw new RegistroInvalido('viagem não foi salva')
    await sincronizarAbastecimentoDaViagem(tx, usuarioId, entrada, salva.id, valores)
    await registrarCriacao(tx, usuarioId, 'viagem', salva.id)
    return { ...salva, tipo: 'viagem' as const }
}

/**
 * O abastecimento que nasce embutido no lancamento de viagem (litros/vl_litro/posto
 * digitados ali mesmo), vinculado por `abastecimento.viagemId`. Cria quando vieram
 * litros e ainda nao existia, atualiza quando ja existia, e apaga (soft-delete) quando
 * os litros sumiram de uma edicao -- os tres casos do mesmo lado do `atualizarRegistro`
 * e do `salvarViagemEm`, por isso uma funcao so para os dois caminhos.
 *
 * Reaproveita base/veiculo/motorista/rota que `valoresDaViagem` ja resolveu, sem bater
 * no cadastro de novo. A permissao de 'abastecimento' so e cobrada quando litros vem
 * preenchido -- sem isso, quem so tem permissao de 'viagem' nunca precisa dela.
 */
async function sincronizarAbastecimentoDaViagem(
  tx: Escritor,
  usuarioId: string,
  entrada: EntradaViagem,
  viagemId: string,
  valoresViagem: { baseId: string; veiculoId: string; motoristaId: string; rotaId: string },
) {
  // Inclui o apagado: `abastecimento_viagem_uk` vale para toda linha com `viagem_id`, apagada
  // ou nao, entao a viagem tem no maximo UM abastecimento embutido na vida. Quando ele foi
  // tirado (por edicao ou pelo historico) e depois a pessoa poe abastecimento de novo, o certo
  // e reaproveitar essa linha, e nao inserir outra: inserir estourava o indice com 500.
  const [existente] = await tx
    .select({ id: abastecimento.id, apagadoEm: abastecimento.apagadoEm })
    .from(abastecimento)
    .where(eq(abastecimento.viagemId, viagemId))

  // `km` e o hodometro de cada abastecimento. Sem `paradas` (o formato antigo, um so), o
  // hodometro continua sendo o km de chegada da viagem, como sempre foi.
  const lista: ReadonlyArray<{ litros: number; vl_litro: number; posto: string | null; km?: number | null }> =
    entrada.paradas && entrada.paradas.length > 0
      ? entrada.paradas
      : entrada.litros !== null && entrada.vl_litro !== null
      ? [{ litros: entrada.litros, vl_litro: entrada.vl_litro, posto: entrada.posto, km: entrada.km_chegada }]
      : []

  if (lista.length === 0) {
    // So apaga o que ainda esta de pe: a linha ja apagada continua como esta.
    if (existente && existente.apagadoEm === null) {
      const agora = new Date()
      await tx
        .update(abastecimento)
        .set({ apagadoEm: agora, atualizadoPor: usuarioId, atualizadoEm: agora })
        .where(eq(abastecimento.id, existente.id))
    }
    return
  }

  await contextoPermitido(tx, usuarioId, entrada.base, 'abastecimento', entrada.data_saida)
  // Uma linha por posto, na ordem digitada (`abastecimento_parada_ordem_ck` aceita 1 a 3).
  // `abastecimento_parada_nao_negativo_ck` recusa km = 0 (so aceita nulo ou positivo), o
  // mesmo tratamento que o abastecimento avulso ja da ao campo.
  const paradasDe = (abastecimentoId: string) =>
    lista.map((item, indice) => ({
      abastecimentoId,
      ordem: indice + 1,
      litros: String(item.litros),
      vlLitro: String(item.vl_litro),
      km: item.km || null,
      posto: item.posto,
    }))
  if (existente) {
    const agora = new Date()
    await tx
      .update(abastecimento)
      .set({
        baseId: valoresViagem.baseId,
        veiculoId: valoresViagem.veiculoId,
        rotaId: valoresViagem.rotaId,
        motoristaId: valoresViagem.motoristaId,
        data: entrada.data_saida,
        // Volta ao historico se estava apagado (ver o comentario do select acima).
        apagadoEm: null,
        atualizadoPor: usuarioId,
        atualizadoEm: agora,
      })
      .where(eq(abastecimento.id, existente.id))
    // Troca as paradas inteiras: pode ter ficado mais ou menos postos do que antes.
    await tx.delete(abastecimentoParada).where(eq(abastecimentoParada.abastecimentoId, existente.id))
    await tx.insert(abastecimentoParada).values(paradasDe(existente.id))
    return
  }

  const [salvo] = await tx
    .insert(abastecimento)
    .values({
      baseId: valoresViagem.baseId,
      veiculoId: valoresViagem.veiculoId,
      rotaId: valoresViagem.rotaId,
      motoristaId: valoresViagem.motoristaId,
      data: entrada.data_saida,
      viagemId,
      criadoPor: usuarioId,
      atualizadoPor: usuarioId,
    })
    .returning({ id: abastecimento.id })
  if (!salvo) throw new RegistroInvalido('abastecimento da viagem não foi salvo')
  await tx.insert(abastecimentoParada).values(paradasDe(salvo.id))
}

export function salvarRegistros(db: Db, usuarioId: string, entradas: EntradaRegistro[]) {
  return db.transaction(async (tx) => {
    const salvas: Array<{ id: string; tipo: EntradaRegistro['tipo'] }> = []
    const consumidas = new Set<number>()
    for (const [indice, entrada] of entradas.entries()) {
      if (consumidas.has(indice)) continue
      if (entrada.tipo === 'viagem') salvas.push(await salvarViagemEm(tx, usuarioId, entrada))
      if (entrada.tipo === 'manutencao') salvas.push(await salvarManutencaoEm(tx, usuarioId, entrada))
      if (entrada.tipo === 'quebra') salvas.push(await salvarQuebraEm(tx, usuarioId, entrada))
      if (entrada.tipo === 'abastecimento') {
        const grupo = entrada.viagem_longa
          ? entradas.flatMap((item, outroIndice) => {
              if (
                item.tipo === 'abastecimento' && item.viagem_longa && item.base === entrada.base &&
                item.data === entrada.data && item.placa === entrada.placa && item.rota === entrada.rota
              ) {
                consumidas.add(outroIndice)
                return [item]
              }
              return []
            })
          : [entrada]
        salvas.push(await salvarAbastecimentoEm(tx, usuarioId, grupo))
      }
    }
    return salvas
  })
}

export async function listarRegistros(db: Db, usuarioId: string, nomeBase?: string) {
  const basesPermitidas = await basesDoUsuario(db, usuarioId)
  const basesFiltradas = nomeBase ? basesPermitidas.filter((item) => item.nome === nomeBase) : basesPermitidas
  if (nomeBase && basesFiltradas.length === 0) throw new RegistroInvalido('base não permitida', true)
  const ids = basesFiltradas.map((item) => item.id)
  if (ids.length === 0) return []

  const [viagens, abastecimentos, manutencoes, quebras] = await Promise.all([
    db
      .select({
        id: viagem.id,
        base: base.nome,
        data_saida: viagem.dataSaida,
        hora_saida: viagem.horaSaida,
        data_chegada: viagem.dataChegada,
        hora_prevista: viagem.horaPrevista,
        data_prevista: viagem.dataPrevista,
        hora_chegada: viagem.horaChegada,
        motorista: colaborador.nome,
        veiculo: veiculo.placa,
        rota: rota.nome,
        km_saida: viagem.kmSaida,
        km_chegada: viagem.kmChegada,
        km_rodados: viagem.kmRodados,
        valor_carga: viagem.valorCarga,
        combustivel: viagem.combustivel,
        diarias: viagem.diarias,
        custo_viagem: viagem.custoViagem,
        pct_custo: viagem.pctCusto,
        m2: viagem.m2,
        peso_kg: viagem.pesoKg,
        observacao: viagem.observacao,
        atraso_min: viagem.atrasoMin,
        registrado_em: viagem.criadoEm,
        // Soma de todos os abastecimentos da viagem (ate 3 postos) e o valor medio do litro
        // (gasto total / litros total), pra media km/L e o Excel fecharem com a viagem inteira.
        // "viagem"."id" escrito por extenso: o drizzle tira o nome da tabela de uma coluna
        // dentro de `sql`, e um "id" solto apontaria para o abastecimento da subconsulta.
        litros: sql<string | null>`(
          select sum(p.litros) from abastecimento_parada p
          join abastecimento a on a.id = p.abastecimento_id
          where a.viagem_id = "viagem"."id" and a.apagado_em is null
        )`,
        vl_litro: sql<string | null>`(
          select case when sum(p.litros) > 0 then round(sum(p.valor_total) / sum(p.litros), 3) end
          from abastecimento_parada p
          join abastecimento a on a.id = p.abastecimento_id
          where a.viagem_id = "viagem"."id" and a.apagado_em is null
        )`,
      })
      .from(viagem)
      .innerJoin(base, eq(base.id, viagem.baseId))
      .innerJoin(veiculo, eq(veiculo.id, viagem.veiculoId))
      .innerJoin(colaborador, eq(colaborador.id, viagem.motoristaId))
      .innerJoin(rota, eq(rota.id, viagem.rotaId))
      .where(and(inArray(viagem.baseId, ids), isNull(viagem.apagadoEm)))
      .orderBy(desc(viagem.criadoEm)),
    db
      .select({
        abastecimento_id: abastecimento.id,
        id: abastecimentoParada.id,
        base: base.nome,
        data: abastecimento.data,
        placa: veiculo.placa,
        motorista: colaborador.nome,
        rota: rota.nome,
        viagem_id: abastecimento.viagemId,
        ordem: abastecimentoParada.ordem,
        litros: abastecimentoParada.litros,
        vl_litro: abastecimentoParada.vlLitro,
        valor_total: abastecimentoParada.valorTotal,
        km: abastecimentoParada.km,
        posto: abastecimentoParada.posto,
        registrado_em: abastecimento.criadoEm,
      })
      .from(abastecimento)
      .innerJoin(base, eq(base.id, abastecimento.baseId))
      .innerJoin(veiculo, eq(veiculo.id, abastecimento.veiculoId))
      .leftJoin(rota, eq(rota.id, abastecimento.rotaId))
      // Anulavel: abastecimento gravado antes da coluna existir nao tem motorista.
      .leftJoin(colaborador, eq(colaborador.id, abastecimento.motoristaId))
      .innerJoin(abastecimentoParada, eq(abastecimentoParada.abastecimentoId, abastecimento.id))
      .where(and(inArray(abastecimento.baseId, ids), isNull(abastecimento.apagadoEm))),
    db
      .select({
        id: manutencao.id,
        base: base.nome,
        tipo_manutencao: manutencao.tipoManutencao,
        data_programada: manutencao.dataProgramada,
        data: manutencao.dataEntrada,
        data_entrada: manutencao.dataEntrada,
        hora_entrada: manutencao.horaEntrada,
        data_saida: manutencao.dataSaida,
        hora_saida: manutencao.horaSaida,
        placa: veiculo.placa,
        servico: manutencao.servico,
        valor: manutencao.valor,
        km_odometro: manutencao.kmOdometro,
        fornecedor: manutencao.fornecedor,
        dias_oficina: manutencao.diasOficina,
        status_documental: manutencao.statusDocumental,
        registrado_em: manutencao.criadoEm,
      })
      .from(manutencao)
      .innerJoin(base, eq(base.id, manutencao.baseId))
      .innerJoin(veiculo, eq(veiculo.id, manutencao.veiculoId))
      .where(and(inArray(manutencao.baseId, ids), isNull(manutencao.apagadoEm))),
    db
      .select({
        id: quebra.id,
        base: base.nome,
        data: quebra.data,
        m2_expedido: quebra.m2Expedido,
        m2_quebrado: quebra.m2Quebrado,
        pct_quebra: quebra.pctQuebra,
        observacao: quebra.observacao,
        registrado_em: quebra.criadoEm,
      })
      .from(quebra)
      .innerJoin(base, eq(base.id, quebra.baseId))
      .where(and(inArray(quebra.baseId, ids), isNull(quebra.apagadoEm))),
  ])

  const saida = viagens.map((linha) => ({
    ...linha,
    tipo: 'viagem' as const,
    registrado_em: linha.registrado_em.toISOString(),
    valor_carga: Number(linha.valor_carga),
    combustivel: Number(linha.combustivel),
    diarias: Number(linha.diarias),
    custo_viagem: Number(linha.custo_viagem),
    pct_custo: linha.pct_custo === null ? null : Number(linha.pct_custo),
    m2: linha.m2 === null ? 0 : Number(linha.m2),
    peso_kg: linha.peso_kg === null ? 0 : Number(linha.peso_kg),
    litros: linha.litros === null ? null : Number(linha.litros),
    vl_litro: linha.vl_litro === null ? null : Number(linha.vl_litro),
  })) as Array<Record<string, unknown> & { registrado_em: string }>
  saida.push(...abastecimentos.map((linha) => ({
    ...linha,
    tipo: 'abastecimento',
    slot: linha.ordem === 1 ? 'Saída' : linha.ordem === 2 ? 'Interior' : 'Chegada',
    viagem_longa: abastecimentos.filter((item) => item.abastecimento_id === linha.abastecimento_id).length > 1,
    litros: Number(linha.litros),
    vl_litro: Number(linha.vl_litro),
    valor_total: Number(linha.valor_total),
    registrado_em: linha.registrado_em.toISOString(),
  })))
  saida.push(...manutencoes.map((linha) => ({
    ...linha,
    tipo: 'manutencao',
    valor: Number(linha.valor),
    // Lavagem nao exige orcamento nem OS: sem anexo, nao fica pendente de documento.
    status_documental: linha.status_documental || servicoDispensaDocumento(linha.servico) ? 'concluido' : 'pendente',
    registrado_em: linha.registrado_em.toISOString(),
  })))
  saida.push(...quebras.map((linha) => ({
    ...linha,
    tipo: 'quebra',
    m2_expedido: Number(linha.m2_expedido),
    m2_quebrado: Number(linha.m2_quebrado),
    pct_quebra: Number(linha.pct_quebra),
    registrado_em: linha.registrado_em.toISOString(),
  })))
  return saida.sort((a, b) => b.registrado_em.localeCompare(a.registrado_em))
}

type Leitor = Pick<Db, 'select'>

/**
 * `data` e a data do proprio lancamento (nao a de hoje), porque o fechamento trava pelo
 * mes do registro: lancar ou corrigir um dia de marco so e barrado se marco estiver
 * fechado, mesmo lancado em abril.
 */
async function contextoPermitido(db: Leitor, usuarioId: string, nomeBase: string, tipo: string, data: string) {
  const bases = await basesDoUsuario(db, usuarioId)
  const basePermitida = bases.find((item) => item.nome === nomeBase)
  const [permissao] = await db
    .select({ tipo: usuarioTipo.tipo })
    .from(usuarioTipo)
    .where(and(eq(usuarioTipo.usuarioId, usuarioId), eq(usuarioTipo.tipo, tipo as EntradaRegistro['tipo'])))
  if (!basePermitida || !permissao) throw new RegistroInvalido('operação não permitida', true)
  if (await mesEstaFechado(db, basePermitida.id, data)) {
    throw new RegistroInvalido(`${nomeBase} está com o mês de ${data.slice(0, 7)} fechado para lançamentos`, true)
  }
  return { baseId: basePermitida.id }
}

async function valoresDoAbastecimento(tx: Escritor, usuarioId: string, entradas: EntradaAbastecimento[]) {
  const primeira = entradas[0]
  if (!primeira) throw new RegistroInvalido('abastecimento vazio')
  const contexto = await contextoPermitido(tx, usuarioId, primeira.base, 'abastecimento', primeira.data)
  const [[veiculoAtual], rotas, motoristas] = await Promise.all([
    tx.select({ id: veiculo.id }).from(veiculo).where(and(eq(veiculo.placa, primeira.placa), eq(veiculo.baseId, contexto.baseId))),
    primeira.rota
      ? tx.select({ id: rota.id }).from(rota).where(and(eq(rota.nome, primeira.rota), eq(rota.baseId, contexto.baseId)))
      : Promise.resolve([]),
    tx
      .select({ id: colaborador.id })
      .from(colaborador)
      .where(and(eq(colaborador.nome, primeira.motorista), eq(colaborador.baseId, contexto.baseId))),
  ])
  if (!veiculoAtual || (primeira.rota && !rotas[0]) || !motoristas[0]) throw new RegistroInvalido('cadastro inexistente')
  return {
    cabecalho: {
      baseId: contexto.baseId,
      veiculoId: veiculoAtual.id,
      rotaId: rotas[0]?.id ?? null,
      motoristaId: motoristas[0].id,
      data: primeira.data,
    },
    paradas: entradas.map((item, indice) => ({
      ordem: indice + 1,
      litros: String(item.litros),
      vlLitro: String(item.vl_litro),
      km: item.km,
      posto: item.posto,
    })),
  }
}

async function salvarAbastecimentoEm(
  tx: Escritor,
  usuarioId: string,
  entradas: EntradaAbastecimento[],
) {
  const { cabecalho, paradas } = await valoresDoAbastecimento(tx, usuarioId, entradas)
  const [salvo] = await tx.insert(abastecimento).values({
    ...cabecalho,
    criadoPor: usuarioId,
    atualizadoPor: usuarioId,
  }).returning({ id: abastecimento.id })
  if (!salvo) throw new RegistroInvalido('abastecimento não foi salvo')
  await tx.insert(abastecimentoParada).values(paradas.map((parada) => ({ ...parada, abastecimentoId: salvo.id })))
  await registrarCriacao(tx, usuarioId, 'abastecimento', salvo.id)
  return { id: salvo.id, tipo: 'abastecimento' as const }
}

async function valoresDaManutencao(tx: Escritor, usuarioId: string, entrada: EntradaManutencao) {
  const contexto = await contextoPermitido(tx, usuarioId, entrada.base, 'manutencao', entrada.data_entrada)
  const [veiculoAtual] = await tx.select({ id: veiculo.id }).from(veiculo).where(and(eq(veiculo.placa, entrada.placa), eq(veiculo.baseId, contexto.baseId)))
  if (!veiculoAtual) throw new RegistroInvalido('veículo inexistente')
  return {
    baseId: contexto.baseId,
    veiculoId: veiculoAtual.id,
    tipoManutencao: entrada.tipo_manutencao,
    dataProgramada: entrada.data_programada,
    dataEntrada: entrada.data_entrada,
    horaEntrada: entrada.hora_entrada,
    dataSaida: entrada.data_saida,
    horaSaida: entrada.hora_saida,
    servico: entrada.servico,
    valor: String(entrada.valor),
    kmOdometro: entrada.km_odometro,
    fornecedor: entrada.fornecedor,
  }
}

async function salvarManutencaoEm(tx: Escritor, usuarioId: string, entrada: EntradaManutencao) {
  const valores = await valoresDaManutencao(tx, usuarioId, entrada)
  const [salva] = await tx.insert(manutencao).values({
    ...valores,
    criadoPor: usuarioId,
    atualizadoPor: usuarioId,
  }).returning({ id: manutencao.id })
  if (!salva) throw new RegistroInvalido('manutenção não foi salva')
  await renovarItemPreventivo(tx, usuarioId, valores.veiculoId, entrada)
  await registrarCriacao(tx, usuarioId, 'manutencao', salva.id)
  return { ...salva, tipo: 'manutencao' as const }
}

/** Servicos que nao precisam de orcamento nem OS anexados para contar como documentados. */
function servicoDispensaDocumento(servico: unknown): boolean {
  return typeof servico === 'string' && servico.trim().toLowerCase() === 'lavagem'
}

/**
 * Lancar uma preventiva renova a contagem do item do plano: o `ultimo_km` passa a ser o
 * km da manutencao (ou, sem ele, o maior km de chegada ja registrado do veiculo), e o
 * vencimento recalcula a partir dai. So sobe: lancar um servico atrasado, de km menor,
 * nao faz o item andar para tras. Servico fora do catalogo (ou item que o veiculo nao
 * tem no plano) nao muda nada.
 */
async function renovarItemPreventivo(
  tx: Escritor,
  usuarioId: string,
  veiculoId: string,
  entrada: EntradaManutencao,
): Promise<void> {
  if (entrada.tipo_manutencao !== 'preventiva') return
  const [tipo] = await tx
    .select({ id: tipoPreventivo.id })
    .from(tipoPreventivo)
    .where(sql`lower(${tipoPreventivo.nome}) = ${entrada.servico.trim().toLowerCase()}`)
  if (!tipo) return
  let km = entrada.km_odometro
  if (!km) {
    const [ultimo] = await tx
      .select({ km: max(viagem.kmChegada) })
      .from(viagem)
      .where(and(eq(viagem.veiculoId, veiculoId), isNull(viagem.apagadoEm)))
    km = ultimo?.km ?? null
  }
  if (!km || km <= 0) return
  await tx
    .update(itemPreventivo)
    .set({ ultimoKm: km, atualizadoPor: usuarioId, atualizadoEm: new Date() })
    .where(and(
      eq(itemPreventivo.veiculoId, veiculoId),
      eq(itemPreventivo.tipoPreventivoId, tipo.id),
      isNull(itemPreventivo.apagadoEm),
      or(isNull(itemPreventivo.ultimoKm), lt(itemPreventivo.ultimoKm, km)),
    ))
}

async function valoresDaQuebra(tx: Escritor, usuarioId: string, entrada: EntradaQuebra) {
  const contexto = await contextoPermitido(tx, usuarioId, entrada.base, 'quebra', entrada.data)
  return {
    baseId: contexto.baseId,
    data: entrada.data,
    m2Expedido: String(entrada.m2_expedido),
    m2Quebrado: String(entrada.m2_quebrado),
    observacao: entrada.observacao,
  }
}

async function salvarQuebraEm(tx: Escritor, usuarioId: string, entrada: EntradaQuebra) {
  const valores = await valoresDaQuebra(tx, usuarioId, entrada)
  const [salva] = await tx.insert(quebra).values({
    ...valores,
    criadoPor: usuarioId,
    atualizadoPor: usuarioId,
  }).returning({ id: quebra.id })
  if (!salva) throw new RegistroInvalido('quebra não foi salva')
  await registrarCriacao(tx, usuarioId, 'quebra', salva.id)
  return { ...salva, tipo: 'quebra' as const }
}

/**
 * A edicao de um lancamento ja gravado, pela tela de registro.
 *
 * Reescreve o registro inteiro com o que a tela mandou, pela mesma montagem do POST, e
 * marca quem mexeu e quando. O abastecimento troca o cabecalho e refaz as paradas: a tela
 * edita o grupo todo, e a ordem das paradas e a posicao dentro dele.
 *
 * A permissao e cobrada duas vezes. Sobre a base onde o registro esta hoje, para quem nao
 * enxerga a base nao conseguir mexer so por saber o id; e sobre a base que chega, porque
 * mudar a base e lancar na nova. Registro apagado e registro inexistente saem iguais.
 */
export async function atualizarRegistro(
  db: Db,
  usuarioId: string,
  id: string,
  entradas: EntradaRegistro[],
): Promise<{ id: string; tipo: EntradaRegistro['tipo'] }> {
  const primeira = entradas[0]
  if (!primeira) throw new RegistroInvalido('registro vazio')
  const agora = new Date()
  const marca = { atualizadoPor: usuarioId, atualizadoEm: agora }

  return await db.transaction(async (tx) => {
    // O mes fechado e cobrado duas vezes: aqui, sobre a data onde o registro esta hoje (quem
    // nao pode editar um marco fechado nao pode so porque mudou a data para abril), e de novo
    // dentro de `valoresDaX`, sobre a data nova que a tela mandou (contextoPermitido la dentro).
    if (primeira.tipo === 'viagem') {
      const [atual] = await tx
        .select({ nome: base.nome, data: viagem.dataSaida })
        .from(viagem)
        .innerJoin(base, eq(base.id, viagem.baseId))
        .where(and(eq(viagem.id, id), isNull(viagem.apagadoEm)))
      if (!atual) throw new RegistroAusente()
      await contextoPermitido(tx, usuarioId, atual.nome, 'viagem', atual.data)
      const antes = await descreverRegistro(tx, 'viagem', id)
      const valores = await valoresDaViagem(tx, usuarioId, primeira)
      await tx.update(viagem).set({ ...valores, ...marca }).where(eq(viagem.id, id))
      await sincronizarAbastecimentoDaViagem(tx, usuarioId, primeira, id, valores)
      await registrarAlteracao(tx, usuarioId, 'viagem', id, antes)
    } else if (primeira.tipo === 'manutencao') {
      const [atual] = await tx
        .select({ nome: base.nome, data: manutencao.dataEntrada })
        .from(manutencao)
        .innerJoin(base, eq(base.id, manutencao.baseId))
        .where(and(eq(manutencao.id, id), isNull(manutencao.apagadoEm)))
      if (!atual) throw new RegistroAusente()
      await contextoPermitido(tx, usuarioId, atual.nome, 'manutencao', atual.data)
      const antes = await descreverRegistro(tx, 'manutencao', id)
      const valores = await valoresDaManutencao(tx, usuarioId, primeira)
      await tx.update(manutencao).set({ ...valores, ...marca }).where(eq(manutencao.id, id))
      await registrarAlteracao(tx, usuarioId, 'manutencao', id, antes)
    } else if (primeira.tipo === 'quebra') {
      const [atual] = await tx
        .select({ nome: base.nome, data: quebra.data })
        .from(quebra)
        .innerJoin(base, eq(base.id, quebra.baseId))
        .where(and(eq(quebra.id, id), isNull(quebra.apagadoEm)))
      if (!atual) throw new RegistroAusente()
      await contextoPermitido(tx, usuarioId, atual.nome, 'quebra', atual.data)
      const antes = await descreverRegistro(tx, 'quebra', id)
      const valores = await valoresDaQuebra(tx, usuarioId, primeira)
      await tx.update(quebra).set({ ...valores, ...marca }).where(eq(quebra.id, id))
      await registrarAlteracao(tx, usuarioId, 'quebra', id, antes)
    } else {
      const [atual] = await tx
        .select({ nome: base.nome, data: abastecimento.data })
        .from(abastecimento)
        .innerJoin(base, eq(base.id, abastecimento.baseId))
        .where(and(eq(abastecimento.id, id), isNull(abastecimento.apagadoEm)))
      if (!atual) throw new RegistroAusente()
      await contextoPermitido(tx, usuarioId, atual.nome, 'abastecimento', atual.data)
      const antes = await descreverRegistro(tx, 'abastecimento', id)
      const paradasNovas = entradas.filter((e): e is EntradaAbastecimento => e.tipo === 'abastecimento')
      const { cabecalho, paradas } = await valoresDoAbastecimento(tx, usuarioId, paradasNovas)
      await tx.update(abastecimento).set({ ...cabecalho, ...marca }).where(eq(abastecimento.id, id))
      await tx.delete(abastecimentoParada).where(eq(abastecimentoParada.abastecimentoId, id))
      await tx.insert(abastecimentoParada).values(paradas.map((parada) => ({ ...parada, abastecimentoId: id })))
      await registrarAlteracao(tx, usuarioId, 'abastecimento', id, antes)
    }
    return { id, tipo: primeira.tipo }
  })
}

/**
 * Apaga um lancamento so, pela mesma dupla tipo+id que a edicao usa -- no abastecimento,
 * o id do cabecalho, e as paradas somem junto porque `listarRegistros` so enxerga o grupo
 * pelo `apagadoEm` do cabecalho. Soft-delete, igual ao resto da casa: quem errou um
 * lancamento o tira do historico, mas a linha continua no banco.
 */
export async function apagarRegistro(
  db: Db,
  usuarioId: string,
  tipo: EntradaRegistro['tipo'],
  id: string,
): Promise<void> {
  const agora = new Date()
  const marca = { apagadoEm: agora, atualizadoPor: usuarioId, atualizadoEm: agora }

  await db.transaction(async (tx) => {
    if (tipo === 'viagem') {
      const [atual] = await tx
        .select({ nome: base.nome, data: viagem.dataSaida })
        .from(viagem)
        .innerJoin(base, eq(base.id, viagem.baseId))
        .where(and(eq(viagem.id, id), isNull(viagem.apagadoEm)))
      if (!atual) throw new RegistroAusente()
      await contextoPermitido(tx, usuarioId, atual.nome, 'viagem', atual.data)
      const antes = await descreverRegistro(tx, 'viagem', id)
      await tx.update(viagem).set(marca).where(eq(viagem.id, id))
      await registrarExclusao(tx, usuarioId, 'viagem', id, antes)
      // Soft-delete nao aciona o `onDelete: cascade` do FK -- esse so dispara num DELETE
      // fisico, que esta casa nunca faz. O abastecimento embutido precisa ser apagado
      // explicitamente junto, senao sobrevive sozinho no historico sem a viagem dele.
      await tx
        .update(abastecimento)
        .set(marca)
        .where(and(eq(abastecimento.viagemId, id), isNull(abastecimento.apagadoEm)))
    } else if (tipo === 'manutencao') {
      const [atual] = await tx
        .select({ nome: base.nome, data: manutencao.dataEntrada })
        .from(manutencao)
        .innerJoin(base, eq(base.id, manutencao.baseId))
        .where(and(eq(manutencao.id, id), isNull(manutencao.apagadoEm)))
      if (!atual) throw new RegistroAusente()
      await contextoPermitido(tx, usuarioId, atual.nome, 'manutencao', atual.data)
      const antes = await descreverRegistro(tx, 'manutencao', id)
      await tx.update(manutencao).set(marca).where(eq(manutencao.id, id))
      await registrarExclusao(tx, usuarioId, 'manutencao', id, antes)
    } else if (tipo === 'quebra') {
      const [atual] = await tx
        .select({ nome: base.nome, data: quebra.data })
        .from(quebra)
        .innerJoin(base, eq(base.id, quebra.baseId))
        .where(and(eq(quebra.id, id), isNull(quebra.apagadoEm)))
      if (!atual) throw new RegistroAusente()
      await contextoPermitido(tx, usuarioId, atual.nome, 'quebra', atual.data)
      const antes = await descreverRegistro(tx, 'quebra', id)
      await tx.update(quebra).set(marca).where(eq(quebra.id, id))
      await registrarExclusao(tx, usuarioId, 'quebra', id, antes)
    } else {
      const [atual] = await tx
        .select({ nome: base.nome, data: abastecimento.data })
        .from(abastecimento)
        .innerJoin(base, eq(base.id, abastecimento.baseId))
        .where(and(eq(abastecimento.id, id), isNull(abastecimento.apagadoEm)))
      if (!atual) throw new RegistroAusente()
      await contextoPermitido(tx, usuarioId, atual.nome, 'abastecimento', atual.data)
      const antes = await descreverRegistro(tx, 'abastecimento', id)
      await tx.update(abastecimento).set(marca).where(eq(abastecimento.id, id))
      await registrarExclusao(tx, usuarioId, 'abastecimento', id, antes)
    }
  })
}

/** Os quatro tipos, na ordem em que a tela os mostra. */
const TIPOS = ['viagem', 'abastecimento', 'manutencao', 'quebra'] as const

export type ApagadosPorTipo = Record<(typeof TIPOS)[number], number>

/**
 * O "Limpar hoje" da tela de registro: tudo que a base lancou naquele dia sai da
 * lista.
 *
 * Soft-delete, nunca DELETE fisico. Sao lancamentos operacionais que alimentam
 * indicador, e o que a fase 2 precisa e que a linha suma da tela, nao do banco.
 *
 * A data comparada e a mesma que a tela usa para agrupar o dia: `data_saida` na
 * viagem, `data_entrada` na manutencao e `data` nas outras duas. O abastecimento
 * apagado leva junto as paradas, porque `listarRegistros` so as alcanca pelo pai.
 *
 * Autorizacao pelo `contextoPermitido`, tipo a tipo: o botao limpa os quatro de
 * uma vez, entao quem nao pode apagar um deles nao pode apagar o dia. Recusa da
 * base ou do tipo sai como 403 pelo mesmo caminho do POST.
 */
export async function apagarRegistrosDoDia(
  db: Db,
  usuarioId: string,
  nomeBase: string,
  data: string,
): Promise<{ apagados: number; por_tipo: ApagadosPorTipo }> {
  return await db.transaction(async (tx) => {
    let baseId = ''
    for (const tipo of TIPOS) {
      const contexto = await contextoPermitido(tx, usuarioId, nomeBase, tipo, data)
      baseId = contexto.baseId
    }

    const agora = new Date()
    const marca = { apagadoEm: agora, atualizadoPor: usuarioId, atualizadoEm: agora }
    const [viagens, abastecimentos, manutencoes, quebras] = await Promise.all([
      tx
        .update(viagem)
        .set(marca)
        .where(and(eq(viagem.baseId, baseId), eq(viagem.dataSaida, data), isNull(viagem.apagadoEm)))
        .returning({ id: viagem.id }),
      tx
        .update(abastecimento)
        .set(marca)
        .where(and(
          eq(abastecimento.baseId, baseId),
          eq(abastecimento.data, data),
          isNull(abastecimento.apagadoEm),
        ))
        .returning({ id: abastecimento.id }),
      tx
        .update(manutencao)
        .set(marca)
        .where(and(
          eq(manutencao.baseId, baseId),
          eq(manutencao.dataEntrada, data),
          isNull(manutencao.apagadoEm),
        ))
        .returning({ id: manutencao.id }),
      tx
        .update(quebra)
        .set(marca)
        .where(and(eq(quebra.baseId, baseId), eq(quebra.data, data), isNull(quebra.apagadoEm)))
        .returning({ id: quebra.id }),
    ])

    const por_tipo = {
      viagem: viagens.length,
      abastecimento: abastecimentos.length,
      manutencao: manutencoes.length,
      quebra: quebras.length,
    }
    const apagados = Object.values(por_tipo).reduce((soma, item) => soma + item, 0)
    // Uma linha por tipo, e nao uma por lancamento: o dia inteiro some de uma vez, e a lista
    // de atividades nao precisa de dezenas de linhas iguais para dizer isso.
    for (const tipo of TIPOS) {
      if (por_tipo[tipo] === 0) continue
      await registrarAtividade(tx, {
        usuarioId,
        acao: 'apagou',
        tipo,
        base: nomeBase,
        registroId: null,
        resumo: `${por_tipo[tipo]} ${por_tipo[tipo] === 1 ? 'lançamento' : 'lançamentos'} de ${tipo} do dia ${diaMesDe(data)} (Limpar hoje)`,
      })
    }
    return { apagados, por_tipo }
  })
}

/**
 * As bases do usuario no vocabulario do registro, onde a recusa so tem duas
 * formas e a de 403 e o booleano `proibido`. A leitura em si mora em
 * `permissao.ts`, que e a mesma para os quatro dominios.
 */
async function basesDoUsuario(db: Leitor, usuarioId: string) {
  const permissao = await lerPermissao(db, usuarioId)
  if (!permissao) throw new RegistroInvalido('usuário inexistente', true)
  return permissao.bases
}

// ---------- ligar um abastecimento avulso a uma viagem ----------

/** Uma viagem aceita ate 3 abastecimentos (`abastecimento_parada_ordem_ck`: saida, interior e chegada). */
const MAXIMO_DE_PARADAS_NA_VIAGEM = 3

/** A janela em que um abastecimento ainda "pertence" a uma viagem: do dia antes da saida a duas semanas depois da chegada. */
const DIAS_ANTES_DA_SAIDA = 1
const DIAS_DEPOIS_DA_CHEGADA = 14

export type ViagemProvavel = {
  id: string
  data_saida: string
  data_chegada: string | null
  rota: string
  motorista: string
  veiculo: string
  /** Quantas paradas de abastecimento a viagem ja tem. */
  paradas_na_viagem: number
  /** Cabem as paradas deste abastecimento (no maximo 3 por viagem). */
  cabe: boolean
  mesma_rota: boolean
  /** A viagem e do mesmo veiculo do abastecimento. */
  mesma_placa: boolean
  /** A data do abastecimento cai entre a saida e a chegada da viagem. */
  dentro_do_periodo: boolean
  /** 0 quando esta dentro do periodo; senao, os dias ate a saida ou a chegada, o que estiver mais perto. */
  dias_de_distancia: number
}

function diasEntre(a: string, b: string): number {
  return Math.round((Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10)) -
    Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10))) / 86_400_000)
}

function somarDias(data: string, dias: number): string {
  const d = new Date(Date.UTC(+data.slice(0, 4), +data.slice(5, 7) - 1, +data.slice(8, 10) + dias))
  return d.toISOString().slice(0, 10)
}

/** O abastecimento avulso (sem viagem e ainda de pe), com o que a ligacao precisa saber dele. */
async function lerAvulso(db: Leitor, abastecimentoId: string) {
  const [cabecalho] = await db
    .select({
      id: abastecimento.id,
      baseId: abastecimento.baseId,
      baseNome: base.nome,
      veiculoId: abastecimento.veiculoId,
      rotaId: abastecimento.rotaId,
      data: abastecimento.data,
      viagemId: abastecimento.viagemId,
      apagadoEm: abastecimento.apagadoEm,
    })
    .from(abastecimento)
    .innerJoin(base, eq(base.id, abastecimento.baseId))
    .where(eq(abastecimento.id, abastecimentoId))
  if (!cabecalho || cabecalho.apagadoEm !== null) throw new RegistroAusente()
  if (cabecalho.viagemId !== null) throw new RegistroInvalido('Este abastecimento já está ligado a uma viagem.')
  const paradas = await db
    .select({ id: abastecimentoParada.id, ordem: abastecimentoParada.ordem })
    .from(abastecimentoParada)
    .where(eq(abastecimentoParada.abastecimentoId, abastecimentoId))
    .orderBy(abastecimentoParada.ordem)
  return { ...cabecalho, paradas }
}

/**
 * As viagens a que um abastecimento avulso pode pertencer, da mais provavel para a menos:
 * mesma placa e mesma base, com o abastecimento entre a saida e a chegada, ou perto delas
 * (um dia antes da saida ate duas semanas depois da chegada, que e quando o abastecimento do
 * retorno costuma ser lancado). A rota igual desempata. O sistema so sugere: quem liga e a
 * pessoa, porque duas viagens da mesma placa na mesma semana nao se distinguem pela data.
 */
export async function listarViagensProvaveis(
  db: Leitor,
  usuarioId: string,
  abastecimentoId: string,
): Promise<ViagemProvavel[]> {
  const avulso = await lerAvulso(db, abastecimentoId)
  const bases = await basesDoUsuario(db, usuarioId)
  if (!bases.some((item) => item.id === avulso.baseId)) throw new RegistroInvalido('operação não permitida', true)

  const viagens = await db
    .select({
      id: viagem.id,
      dataSaida: viagem.dataSaida,
      dataChegada: viagem.dataChegada,
      rotaId: viagem.rotaId,
      rota: rota.nome,
      motorista: colaborador.nome,
      placa: veiculo.placa,
    })
    .from(viagem)
    .innerJoin(rota, eq(rota.id, viagem.rotaId))
    .innerJoin(colaborador, eq(colaborador.id, viagem.motoristaId))
    .innerJoin(veiculo, eq(veiculo.id, viagem.veiculoId))
    .where(and(
      eq(viagem.veiculoId, avulso.veiculoId),
      eq(viagem.baseId, avulso.baseId),
      isNull(viagem.apagadoEm),
      // Pre-filtro largo: a saida e no maximo 60 dias antes (viagem longa) ate 1 dia depois.
      gte(viagem.dataSaida, somarDias(avulso.data, -60)),
      lte(viagem.dataSaida, somarDias(avulso.data, DIAS_ANTES_DA_SAIDA)),
    ))
  if (viagens.length === 0) return []

  const doAbastecimento = await db
    .select({ viagemId: abastecimento.viagemId, paradaId: abastecimentoParada.id })
    .from(abastecimento)
    .innerJoin(abastecimentoParada, eq(abastecimentoParada.abastecimentoId, abastecimento.id))
    .where(and(inArray(abastecimento.viagemId, viagens.map((v) => v.id)), isNull(abastecimento.apagadoEm)))
  const paradasPorViagem = new Map<string, number>()
  for (const linha of doAbastecimento) {
    if (linha.viagemId === null) continue
    paradasPorViagem.set(linha.viagemId, (paradasPorViagem.get(linha.viagemId) ?? 0) + 1)
  }

  const provaveis: ViagemProvavel[] = []
  for (const v of viagens) {
    const fim = v.dataChegada ?? v.dataSaida
    const antesDaSaida = diasEntre(v.dataSaida, avulso.data) // positivo: abastecimento antes da saida
    const depoisDaChegada = diasEntre(avulso.data, fim) // positivo: abastecimento depois da chegada
    if (antesDaSaida > DIAS_ANTES_DA_SAIDA || depoisDaChegada > DIAS_DEPOIS_DA_CHEGADA) continue
    const dentro = antesDaSaida <= 0 && depoisDaChegada <= 0
    const paradasNaViagem = paradasPorViagem.get(v.id) ?? 0
    provaveis.push({
      id: v.id,
      data_saida: v.dataSaida,
      data_chegada: v.dataChegada,
      rota: v.rota,
      motorista: v.motorista,
      veiculo: v.placa,
      paradas_na_viagem: paradasNaViagem,
      cabe: paradasNaViagem + avulso.paradas.length <= MAXIMO_DE_PARADAS_NA_VIAGEM,
      mesma_rota: avulso.rotaId !== null && avulso.rotaId === v.rotaId,
      mesma_placa: true,
      dentro_do_periodo: dentro,
      dias_de_distancia: dentro ? 0 : Math.max(antesDaSaida, depoisDaChegada, 0),
    })
  }
  return provaveis
    .sort((a, b) =>
      Number(b.dentro_do_periodo) - Number(a.dentro_do_periodo) ||
      Number(b.mesma_rota) - Number(a.mesma_rota) ||
      a.dias_de_distancia - b.dias_de_distancia ||
      b.data_saida.localeCompare(a.data_saida)
    )
    .slice(0, 10)
}

/**
 * As viagens para a pessoa ESCOLHER quando a sugestao nao serve. A sugestao so olha as datas
 * perto do abastecimento, e quem abastece de vez em quando (a Imperatriz) tem abastecimento
 * longe de qualquer viagem, ou que serviu varias. Aqui vale qualquer data: as 40 viagens mais
 * recentes da base (da mesma placa, a menos que peca todas), com busca por rota, motorista,
 * placa ou data. O sistema nao julga se faz sentido; mostra o que a pessoa precisa para decidir.
 */
export async function listarViagensParaEscolher(
  db: Leitor,
  usuarioId: string,
  abastecimentoId: string,
  filtro: { todasAsPlacas?: boolean; busca?: string } = {},
): Promise<ViagemProvavel[]> {
  const avulso = await lerAvulso(db, abastecimentoId)
  const bases = await basesDoUsuario(db, usuarioId)
  if (!bases.some((item) => item.id === avulso.baseId)) throw new RegistroInvalido('operação não permitida', true)

  const condicoes = [eq(viagem.baseId, avulso.baseId), isNull(viagem.apagadoEm)]
  if (!filtro.todasAsPlacas) condicoes.push(eq(viagem.veiculoId, avulso.veiculoId))
  const lidas = await db
    .select({
      id: viagem.id,
      dataSaida: viagem.dataSaida,
      dataChegada: viagem.dataChegada,
      rotaId: viagem.rotaId,
      rota: rota.nome,
      motorista: colaborador.nome,
      placa: veiculo.placa,
      veiculoId: viagem.veiculoId,
    })
    .from(viagem)
    .innerJoin(rota, eq(rota.id, viagem.rotaId))
    .innerJoin(colaborador, eq(colaborador.id, viagem.motoristaId))
    .innerJoin(veiculo, eq(veiculo.id, viagem.veiculoId))
    .where(and(...condicoes))
    .orderBy(desc(viagem.dataSaida), desc(viagem.id))
    .limit(300)

  const alvo = (filtro.busca ?? '').trim().toLowerCase()
  const viagens = lidas
    .filter((v) => {
      if (alvo === '') return true
      const [, mes, dia] = v.dataSaida.split('-')
      return `${v.rota} ${v.motorista} ${v.placa} ${dia}/${mes}`.toLowerCase().includes(alvo)
    })
    .slice(0, 40)
  if (viagens.length === 0) return []

  const doAbastecimento = await db
    .select({ viagemId: abastecimento.viagemId, paradaId: abastecimentoParada.id })
    .from(abastecimento)
    .innerJoin(abastecimentoParada, eq(abastecimentoParada.abastecimentoId, abastecimento.id))
    .where(and(inArray(abastecimento.viagemId, viagens.map((v) => v.id)), isNull(abastecimento.apagadoEm)))
  const paradasPorViagem = new Map<string, number>()
  for (const linha of doAbastecimento) {
    if (linha.viagemId === null) continue
    paradasPorViagem.set(linha.viagemId, (paradasPorViagem.get(linha.viagemId) ?? 0) + 1)
  }

  return viagens.map((v) => {
    const fim = v.dataChegada ?? v.dataSaida
    const antesDaSaida = diasEntre(v.dataSaida, avulso.data)
    const depoisDaChegada = diasEntre(avulso.data, fim)
    const dentro = antesDaSaida <= 0 && depoisDaChegada <= 0
    const paradasNaViagem = paradasPorViagem.get(v.id) ?? 0
    return {
      id: v.id,
      data_saida: v.dataSaida,
      data_chegada: v.dataChegada,
      rota: v.rota,
      motorista: v.motorista,
      veiculo: v.placa,
      paradas_na_viagem: paradasNaViagem,
      cabe: paradasNaViagem + avulso.paradas.length <= MAXIMO_DE_PARADAS_NA_VIAGEM,
      mesma_rota: avulso.rotaId !== null && avulso.rotaId === v.rotaId,
      mesma_placa: v.veiculoId === avulso.veiculoId,
      dentro_do_periodo: dentro,
      // Aqui a distancia pode ser grande; e so uma informacao, nao um corte.
      dias_de_distancia: dentro ? 0 : Math.max(antesDaSaida, depoisDaChegada, 0),
    }
  })
}

/**
 * Liga um abastecimento avulso a uma viagem escolhida por quem lanca.
 *
 * - Mesma base e mesma placa: abastecimento de um caminhao nao entra na viagem de outro.
 * - Viagem sem abastecimento: o avulso passa a ser o abastecimento da viagem (leva a rota e o
 *   motorista dela). Viagem que ja tem um: as paradas do avulso se juntam as dela, no maximo 3,
 *   e o cabecalho do avulso sai do historico para nao contar duas vezes.
 * - O combustivel da viagem passa a ser a soma dos abastecimentos dela, que e o que o Registrar
 *   ja faz quando ha litros: o valor digitado antes e substituido, e e isso que entra no custo
 *   por km e no custo por m².
 * - Tudo numa transacao, com a linha no registro de atividades (quem ligou, o que mudou).
 */
export async function vincularAbastecimentoAViagem(
  db: Db,
  usuarioId: string,
  abastecimentoId: string,
  viagemId: string,
  /** Confirmacao explicita para ligar a viagem de OUTRO veiculo (placa digitada errada, por exemplo). */
  permitirOutraPlaca = false,
): Promise<{ viagem_id: string; combustivel: number; paradas_na_viagem: number }> {
  return await db.transaction(async (tx) => {
    const avulso = await lerAvulso(tx, abastecimentoId)
    const [alvo] = await tx
      .select({
        id: viagem.id,
        baseId: viagem.baseId,
        veiculoId: viagem.veiculoId,
        rotaId: viagem.rotaId,
        motoristaId: viagem.motoristaId,
        dataSaida: viagem.dataSaida,
        apagadoEm: viagem.apagadoEm,
      })
      .from(viagem)
      .where(eq(viagem.id, viagemId))
    if (!alvo || alvo.apagadoEm !== null) throw new RegistroAusente()
    if (alvo.baseId !== avulso.baseId) throw new RegistroInvalido('O abastecimento e a viagem são de bases diferentes.')
    if (alvo.veiculoId !== avulso.veiculoId && !permitirOutraPlaca) {
      throw new RegistroInvalido('A placa do abastecimento é diferente da placa da viagem.')
    }

    // Quem altera a viagem e o abastecimento precisa poder os dois, no mes de cada um.
    await contextoPermitido(tx, usuarioId, avulso.baseNome, 'abastecimento', avulso.data)
    await contextoPermitido(tx, usuarioId, avulso.baseNome, 'viagem', alvo.dataSaida)

    const viagemAntes = await descreverRegistro(tx, 'viagem', viagemId)
    const avulsoAntes = await descreverRegistro(tx, 'abastecimento', abastecimentoId)

    // `abastecimento_viagem_uk` vale tambem para linha apagada: a viagem tem no maximo uma linha
    // de abastecimento, de pe ou nao, e e ela que decide o caminho.
    const [existente] = await tx
      .select({ id: abastecimento.id, apagadoEm: abastecimento.apagadoEm })
      .from(abastecimento)
      .where(eq(abastecimento.viagemId, viagemId))
    const agora = new Date()
    let paradasNaViagem: number

    if (existente && existente.apagadoEm === null) {
      const atuais = await tx
        .select({ id: abastecimentoParada.id })
        .from(abastecimentoParada)
        .where(eq(abastecimentoParada.abastecimentoId, existente.id))
      if (atuais.length + avulso.paradas.length > MAXIMO_DE_PARADAS_NA_VIAGEM) {
        throw new RegistroInvalido(
          `A viagem já tem ${atuais.length} ${atuais.length === 1 ? 'abastecimento' : 'abastecimentos'} e cabem no máximo ${MAXIMO_DE_PARADAS_NA_VIAGEM}. Este tem ${avulso.paradas.length}.`,
        )
      }
      // Passa as paradas do avulso para o abastecimento da viagem, depois das que ja existem.
      for (const [indice, parada] of avulso.paradas.entries()) {
        await tx
          .update(abastecimentoParada)
          .set({ abastecimentoId: existente.id, ordem: atuais.length + indice + 1 })
          .where(eq(abastecimentoParada.id, parada.id))
      }
      await tx
        .update(abastecimento)
        .set({ apagadoEm: agora, atualizadoPor: usuarioId, atualizadoEm: agora })
        .where(eq(abastecimento.id, avulso.id))
      await tx
        .update(abastecimento)
        .set({ atualizadoPor: usuarioId, atualizadoEm: agora })
        .where(eq(abastecimento.id, existente.id))
      paradasNaViagem = atuais.length + avulso.paradas.length
    } else {
      // A linha apagada que segurava o lugar da viagem solta o vinculo; ela ja nao aparece em lugar nenhum.
      if (existente) {
        await tx.update(abastecimento).set({ viagemId: null }).where(eq(abastecimento.id, existente.id))
      }
      await tx
        .update(abastecimento)
        .set({
          viagemId,
          rotaId: alvo.rotaId,
          motoristaId: alvo.motoristaId,
          atualizadoPor: usuarioId,
          atualizadoEm: agora,
        })
        .where(eq(abastecimento.id, avulso.id))
      paradasNaViagem = avulso.paradas.length
    }

    const [soma] = await tx
      .select({ total: sql<string>`coalesce(sum(${abastecimentoParada.valorTotal}), 0)` })
      .from(abastecimentoParada)
      .innerJoin(abastecimento, eq(abastecimento.id, abastecimentoParada.abastecimentoId))
      .where(and(eq(abastecimento.viagemId, viagemId), isNull(abastecimento.apagadoEm)))
    const combustivel = Number(soma?.total ?? 0)
    await tx
      .update(viagem)
      .set({ combustivel: String(combustivel), atualizadoPor: usuarioId, atualizadoEm: agora })
      .where(eq(viagem.id, viagemId))

    await registrarAlteracao(tx, usuarioId, 'viagem', viagemId, viagemAntes)
    if (avulsoAntes) {
      await registrarAtividade(tx, {
        usuarioId,
        acao: 'alterou',
        tipo: 'abastecimento',
        base: avulso.baseNome,
        registroId: abastecimentoId,
        resumo: avulsoAntes.resumo,
        mudancas: [{
          campo: 'Viagem',
          antes: 'Sem viagem',
          depois: viagemAntes?.resumo ?? 'Viagem',
        }],
      })
    }
    return { viagem_id: viagemId, combustivel, paradas_na_viagem: paradasNaViagem }
  })
}

/**
 * Define (ou tira) a rota de um abastecimento que nao esta ligado a uma viagem.
 *
 * O abastecimento avulso nasce com a rota opcional, e muita gente o lanca "sem rota". Aqui a
 * pessoa escolhe depois uma das rotas da base dele. A rota tem que ser da mesma base. Quem esta
 * ligado a uma viagem usa a rota dela, e por isso e recusado: para mudar, muda-se a viagem.
 * Fica uma linha em atividades com a rota antes e depois.
 */
export async function definirRotaDoAbastecimento(
  db: Db,
  usuarioId: string,
  abastecimentoId: string,
  rotaId: string | null,
): Promise<{ id: string; rota: string | null }> {
  return await db.transaction(async (tx) => {
    const avulso = await lerAvulso(tx, abastecimentoId)
    let nomeDaRota: string | null = null
    if (rotaId !== null) {
      const [escolhida] = await tx
        .select({ nome: rota.nome, baseId: rota.baseId, ativo: rota.ativo })
        .from(rota)
        .where(eq(rota.id, rotaId))
      if (!escolhida) throw new RegistroInvalido('Rota inexistente.')
      if (escolhida.baseId !== avulso.baseId) {
        throw new RegistroInvalido('A rota é de outra base: escolha uma rota da mesma base do abastecimento.')
      }
      if (!escolhida.ativo) throw new RegistroInvalido('Esta rota está desativada.')
      nomeDaRota = escolhida.nome
    }
    await contextoPermitido(tx, usuarioId, avulso.baseNome, 'abastecimento', avulso.data)

    const antes = await descreverRegistro(tx, 'abastecimento', abastecimentoId)
    await tx
      .update(abastecimento)
      .set({ rotaId, atualizadoPor: usuarioId, atualizadoEm: new Date() })
      .where(eq(abastecimento.id, abastecimentoId))
    await registrarAlteracao(tx, usuarioId, 'abastecimento', abastecimentoId, antes)
    return { id: abastecimentoId, rota: nomeDaRota }
  })
}

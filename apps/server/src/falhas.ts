/**
 * Falha que ninguem tratou, dita em frase.
 *
 * Antes daqui, qualquer erro do banco que nenhuma rota tratava (uma regra CHECK violada, um
 * indice unico, uma chave estrangeira) saia como "500" sem corpo, e quem lancava nao sabia o
 * que corrigir nem quem avisar. Agora o servidor traduz o erro do Postgres numa frase em
 * portugues, com o status certo (400 e 409 quando e o que a pessoa digitou ou o estado do
 * registro, 503 quando o banco nao respondeu) e, so no que nao tem traducao, um codigo curto
 * que tambem vai para o log, para achar a causa exata.
 *
 * O log leva o codigo, o caminho, o codigo SQLSTATE e o nome da regra, e a mensagem cortada;
 * nunca o corpo do pedido.
 */
import { Recusa } from '@ind/db'
import type { Context } from 'hono'
import { HTTPException } from 'hono/http-exception'

export type FalhaTraduzida = {
  readonly status: 400 | 409 | 500 | 503
  readonly erro: string
  /** So nos 500: o codigo que a pessoa informa e que o log tambem traz. */
  readonly codigo: string | null
  /** O que o log guarda sobre o erro do banco. */
  readonly tecnico: { readonly sqlstate: string | null; readonly regra: string | null }
}

type ErroDoBanco = { code: string; constraint: string | null; coluna: string | null }

/** O `PostgresError` vem embrulhado pelo drizzle; ele fica em algum `cause` da cadeia. */
export function erroDoBanco(falha: unknown): ErroDoBanco | null {
  let atual: unknown = falha
  for (let i = 0; i < 8 && atual !== null && typeof atual === 'object'; i++) {
    const erro = atual as { code?: unknown; constraint_name?: unknown; constraint?: unknown; column_name?: unknown; cause?: unknown }
    if (typeof erro.code === 'string' && /^[0-9A-Z]{5}$/.test(erro.code)) {
      const regra = erro.constraint_name ?? erro.constraint
      return {
        code: erro.code,
        constraint: typeof regra === 'string' ? regra : null,
        coluna: typeof erro.column_name === 'string' ? erro.column_name : null,
      }
    }
    atual = erro.cause
  }
  return null
}

/** Falha de rede ou de conexao, que nao tem SQLSTATE. */
function semConexao(falha: unknown): boolean {
  let atual: unknown = falha
  for (let i = 0; i < 8 && atual !== null && typeof atual === 'object'; i++) {
    const erro = atual as { code?: unknown; message?: unknown; cause?: unknown }
    const code = typeof erro.code === 'string' ? erro.code : ''
    const mensagem = typeof erro.message === 'string' ? erro.message : ''
    if (
      ['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'CONNECT_TIMEOUT', 'CONNECTION_CLOSED', 'CONNECTION_ENDED'].includes(code) ||
      /connection (terminated|closed|ended)|connect timeout|timeout exceeded when trying to connect/i.test(mensagem)
    ) return true
    atual = erro.cause
  }
  return false
}

/** As regras do banco que a tela ja viu falhar, ditas pelo que a pessoa precisa fazer. */
const FRASE_DA_REGRA: ReadonlyMap<string, string> = new Map([
  ['abastecimento_viagem_uk', 'Esta viagem já tem um abastecimento lançado. Edite o que existe em vez de criar outro.'],
  ['viagem_chegada_ck', 'A chegada está incompleta: informe data, hora e km de chegada juntos, ou deixe os três em branco.'],
  ['viagem_chegada_ordem_ck', 'A chegada não pode ser anterior à saída.'],
  ['viagem_previsao_ck', 'Informe a hora prevista de chegada junto com a data prevista.'],
  ['viagem_nao_negativo_ck', 'Há um valor negativo, ou o valor da carga está zerado.'],
  ['viagem_janela_ck', 'Há uma data fora do intervalo aceito (de 2020 a 2100). Confira o ano.'],
  ['viagem_hora_sem_segundo_ck', 'As horas da viagem não aceitam segundos.'],
  ['manutencao_saida_ck', 'A saída da manutenção não pode ser anterior à entrada.'],
  ['manutencao_valor_ck', 'O valor da manutenção não pode ser negativo.'],
  ['manutencao_odometro_ck', 'O km do odômetro precisa ser maior que zero.'],
  ['quebra_nao_negativo_ck', 'O m² expedido precisa ser maior que zero, e o quebrado não pode ser negativo.'],
  ['abastecimento_parada_ordem_ck', 'Uma viagem aceita no máximo 3 abastecimentos.'],
  ['abastecimento_parada_nao_negativo_ck', 'Litros precisam ser maiores que zero, e o valor e o km não podem ser negativos.'],
  ['estoque_pneu_quantidade_ck', 'O estoque não pode ficar negativo.'],
  ['rota_nome_base_uk', 'Já existe uma rota com esse nome nessa base.'],
  ['veiculo_placa_unique', 'Já existe um veículo com essa placa.'],
])

export function gerarCodigo(): string {
  return crypto.randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase()
}

export function traduzirFalha(falha: unknown, novoCodigo: () => string = gerarCodigo): FalhaTraduzida {
  const banco = erroDoBanco(falha)
  const regra = banco?.constraint ?? null
  const tecnico = { sqlstate: banco?.code ?? null, regra }
  const frase = regra === null ? undefined : FRASE_DA_REGRA.get(regra)
  const nomeDaRegra = regra === null ? '' : ` (regra: ${regra})`

  if (banco !== null) {
    switch (banco.code) {
      case '23505':
        return { status: 409, erro: frase ?? `Já existe um registro igual a este${nomeDaRegra}.`, codigo: null, tecnico }
      case '23514':
        return {
          status: 400,
          erro: frase ?? `Um dos valores não é aceito pelo sistema${nomeDaRegra}. Confira os campos e tente de novo.`,
          codigo: null,
          tecnico,
        }
      case '23503':
        return {
          status: 409,
          erro: 'Este registro está ligado a outro que não existe mais, ou ainda é usado por outro. Recarregue a página e tente de novo.',
          codigo: null,
          tecnico,
        }
      case '23502':
        return {
          status: 400,
          erro: `Falta um campo obrigatório${banco.coluna === null ? '' : ` (${banco.coluna})`}. Confira o formulário.`,
          codigo: null,
          tecnico,
        }
      case '22003':
        return { status: 400, erro: 'Um número está grande demais. Confira os valores digitados.', codigo: null, tecnico }
      case '22P02':
      case '22007':
      case '22008':
        return { status: 400, erro: 'Um valor foi digitado num formato inválido. Confira datas, horas e números.', codigo: null, tecnico }
      case '40001':
      case '40P01':
        return { status: 409, erro: 'Outro lançamento mexeu nisso ao mesmo tempo. Tente de novo.', codigo: null, tecnico }
      default:
        break
    }
    if (banco.code.startsWith('08') || banco.code === '57P01' || banco.code === '53300') {
      return { status: 503, erro: 'O banco de dados não respondeu. Tente de novo em instantes.', codigo: null, tecnico }
    }
  } else if (semConexao(falha)) {
    return { status: 503, erro: 'O banco de dados não respondeu. Tente de novo em instantes.', codigo: null, tecnico }
  }

  const codigo = novoCodigo()
  return {
    status: 500,
    erro: `Erro interno do servidor. Se continuar, avise o administrador informando o código ${codigo}.`,
    codigo,
    tecnico,
  }
}

/**
 * O `onError` do app. A `Recusa` do dominio ja traz frase e status, entao as rotas nao
 * precisam apanha-la: elas so apanham o que tem limpeza ou frase propria a dar. Fora de `/api` a resposta continua
 * sendo o texto simples de sempre, porque ali nao ha quem leia JSON.
 */
export function responderFalha(falha: Error, c: Context): Response {
  if (falha instanceof HTTPException) return falha.getResponse()
  if (falha instanceof Recusa) return c.json({ erro: falha.message }, falha.status)
  const traduzida = traduzirFalha(falha)
  // O log nunca leva o corpo do pedido: a mensagem do drizzle traz os parametros da consulta.
  console.error(
    JSON.stringify({
      evento: 'falha',
      codigo: traduzida.codigo,
      status: traduzida.status,
      metodo: c.req.method,
      caminho: c.req.path,
      sqlstate: traduzida.tecnico.sqlstate,
      regra: traduzida.tecnico.regra,
      mensagem: String(falha.message).slice(0, 300),
    }),
    falha.stack ?? '',
  )
  if (!c.req.path.startsWith('/api')) return c.text('Erro interno do servidor', 500)
  return c.json({ erro: traduzida.erro, ...(traduzida.codigo === null ? {} : { codigo: traduzida.codigo }) }, traduzida.status)
}

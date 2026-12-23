/**
 * Previsao de custo: quanto uma rota deve custar antes de sair, pela media das viagens ja
 * lancadas. So le os registros; nao grava nada. As contas estao em `js/previsao-custo.ts`.
 */
import { useState } from 'react'
import type { JSX } from 'react'
import { useRegistros } from '../dashboard/carregar.ts'
import { EstadoDosRegistros } from '../dashboard/estado-dos-registros.tsx'
import { lerNumero } from '../dashboard/digitado.ts'
import { brl, brlCentavos, numero, porcento } from '../dashboard/dominio.ts'
import type { Item } from '../dashboard/dominio.ts'
import { Campo, GradeDeCampos } from '../geist/formulario.tsx'
import { Badge, CabecalhoDeBloco, CabecalhoDePagina, Estatistica, Grade } from '../geist/primitivos.tsx'
import type { Celula } from '../geist/primitivos.tsx'
import {
  inicioDoRecorte,
  percentualPrevisto,
  precoMedioDoLitro,
  preverCusto,
} from '../js/previsao-custo.ts'
import type { AbastecimentoParaPreco, Previsao, ViagemParaPrevisao } from '../js/previsao-custo.ts'

/** A mesma meta da tela de Rotas. */
const META_PCT = 7

const BASES_DA_PREVISAO = [
  { valor: 'Raposa', rotulo: 'Raposa' },
  { valor: 'Imperatriz', rotulo: 'Imperatriz' },
]

const RECORTES = [
  { valor: '3', rotulo: 'Últimos 3 meses' },
  { valor: '6', rotulo: 'Últimos 6 meses' },
  { valor: '12', rotulo: 'Últimos 12 meses' },
]

function viagensDa(itens: readonly Item[], base: string, desde: string): ViagemParaPrevisao[] {
  const viagens: ViagemParaPrevisao[] = []
  for (const item of itens) {
    if (item.tipo !== 'viagem' || item.base !== base) continue
    const data = item.quando.slice(0, 10)
    if (data < desde) continue
    viagens.push({
      data,
      rota: item.rota,
      placa: item.veiculo,
      km: item.km,
      combustivel: numero(item.bruto, 'combustivel'),
      diarias: numero(item.bruto, 'diarias'),
      carga: item.valorCarga,
    })
  }
  return viagens
}

function abastecimentosDa(itens: readonly Item[], base: string, desde: string): AbastecimentoParaPreco[] {
  return itens.flatMap((item) =>
    item.tipo === 'abastecimento' && item.base === base && item.data.slice(0, 10) >= desde
      ? [{ data: item.data, litros: item.litros, valorTotal: item.valorTotal }]
      : [],
  )
}

function ordenadas(valores: readonly string[]): string[] {
  return [...new Set(valores.filter((v) => v !== ''))].sort((a, b) => a.localeCompare(b, 'pt-BR'))
}

function litro(valor: number): string {
  return `R$ ${valor.toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}`
}

function celulasDe(previsao: Previsao, carga: number): Celula[] {
  const cargaUsada = carga > 0 ? carga : previsao.cargaMedia
  const pct = percentualPrevisto(previsao.custo, cargaUsada)
  return [
    {
      col: [1, 5],
      linha: 1,
      conteudo: (
        <Estatistica
          rotulo="Custo previsto da viagem"
          valor={brl(previsao.custo)}
          apoio={`entre ${brl(previsao.custoMenor)} e ${brl(previsao.custoMaior)} no histórico`}
        />
      ),
    },
    {
      col: [5, 9],
      linha: 1,
      conteudo: (
        <>
          <Estatistica
            rotulo="% de custo sobre a carga"
            valor={pct === null ? '·' : porcento(pct)}
            apoio={carga > 0
              ? `carga informada de ${brl(carga)} · meta ≤ ${META_PCT}%`
              : `carga média da rota, ${brl(previsao.cargaMedia)} · meta ≤ ${META_PCT}%`}
          />
          {pct === null
            ? null
            : (
              <Badge
                rotulo={pct <= META_PCT ? `Dentro da meta ≤ ${META_PCT}%` : `Acima da meta ≤ ${META_PCT}%`}
                cor={pct <= META_PCT ? 'verde' : 'vermelho'}
              />
            )}
        </>
      ),
    },
    {
      col: [9, 13],
      linha: 1,
      conteudo: (
        <Estatistica
          rotulo="Custo por km"
          valor={brlCentavos(previsao.custoPorKm)}
          apoio={`${Math.round(previsao.km).toLocaleString('pt-BR')} km em média por viagem`}
        />
      ),
    },
    {
      col: [1, 5],
      linha: 2,
      conteudo: (
        <Estatistica
          rotulo="Combustível"
          valor={brl(previsao.combustivel)}
          apoio={previsao.precoCorrigido ? 'corrigido pelo preço do litro informado' : 'média do histórico'}
        />
      ),
    },
    {
      col: [5, 9],
      linha: 2,
      conteudo: <Estatistica rotulo="Diárias" valor={brl(previsao.diarias)} apoio="média do histórico" />,
    },
    {
      col: [9, 13],
      linha: 2,
      conteudo: (
        <Estatistica
          rotulo="Viagens na conta"
          valor={String(previsao.viagens)}
          apoio={previsao.viagens < 3
            ? 'poucas viagens: use o número com cautela'
            : previsao.ignoradas > 0
            ? `${previsao.ignoradas} fora: sem km ou sem custo`
            : 'todas com km e custo'}
        />
      ),
    },
  ]
}

export default function PrevisaoDeCusto(): JSX.Element {
  const registros = useRegistros()
  const [base, definirBase] = useState('Raposa')
  const [rota, definirRota] = useState('')
  const [placa, definirPlaca] = useState('')
  const [meses, definirMeses] = useState('3')
  const [cargaDigitada, definirCarga] = useState('')
  const [precoDigitado, definirPreco] = useState('')

  const hoje = new Date().toLocaleDateString('en-CA')
  const desde = inicioDoRecorte(hoje, Number(meses))
  const daBase = viagensDa(registros.itens, base, desde)
  const rotas = ordenadas(daBase.map((v) => v.rota))
  const daRota = daBase.filter((v) => v.rota === rota)
  const placas = ordenadas(daRota.map((v) => v.placa))
  const escolhidas = daRota.filter((v) => placa === '' || v.placa === placa)

  const medio = precoMedioDoLitro(abastecimentosDa(registros.itens, base, desde))
  const precoHoje = lerNumero(precoDigitado, { milhar: false })
  const previsao = preverCusto(escolhidas, { hoje: precoHoje, medio })

  return (
    <EstadoDosRegistros registros={registros} titulo="Previsão de custo">
      <CabecalhoDePagina
        titulo="Previsão de custo"
        subtitulo="Quanto a rota deve custar, pela média das viagens já feitas · combustível + diárias"
        acoes={null}
      />
      <GradeDeCampos>
        <Campo
          tipo="select"
          rotulo="Base"
          span={3}
          valor={base}
          opcoes={BASES_DA_PREVISAO}
          aoMudar={(v) => { definirBase(v); definirRota(''); definirPlaca('') }}
        />
        <Campo
          tipo="select"
          rotulo="Rota"
          span={5}
          valor={rota}
          dica="Escolha a rota"
          opcoes={rotas.map((r) => ({ valor: r, rotulo: r }))}
          aoMudar={(v) => { definirRota(v); definirPlaca('') }}
        />
        <Campo
          tipo="select"
          rotulo="Placa (opcional)"
          span={4}
          valor={placa}
          dica="Todas as placas"
          opcoes={placas.map((p) => ({ valor: p, rotulo: p }))}
          aoMudar={definirPlaca}
        />
        <Campo tipo="select" rotulo="Histórico" span={4} valor={meses} opcoes={RECORTES} aoMudar={definirMeses} />
        <Campo tipo="dinheiro" rotulo="Valor da carga prevista" span={4} valor={cargaDigitada} aoMudar={definirCarga} />
        <Campo
          tipo="dinheiro"
          rotulo={medio === null ? 'Preço do litro hoje' : `Preço do litro hoje (média: ${litro(medio)})`}
          span={4}
          valor={precoDigitado}
          aoMudar={definirPreco}
        />
      </GradeDeCampos>
      {previsao === null
        ? (
          <CabecalhoDeBloco
            titulo={rota === '' ? 'Escolha a rota para ver a previsão' : 'Sem histórico suficiente para esta escolha'}
            subtitulo={rotas.length === 0
              ? `Nenhuma viagem da base ${base} no período. Aumente o histórico.`
              : 'Só entram viagens concluídas, com km e custo lançados.'}
          />
        )
        : <Grade celulas={celulasDe(previsao, lerNumero(cargaDigitada))} />}
    </EstadoDosRegistros>
  )
}

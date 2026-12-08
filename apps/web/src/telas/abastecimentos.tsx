/**
 * Abastecimentos, a quinta tela do painel: todos os abastecimentos da base e do periodo, com a
 * rota de cada um e a viagem de origem.
 *
 * O abastecimento lancado avulso (aba Abastecimento do Registrar) nasce sem viagem, e por isso
 * nao entra no combustivel da viagem nem no custo por km. Aqui ele aparece marcado "Sem viagem",
 * e o botao "Ligar a uma viagem" abre as viagens provaveis (mesma placa, datas proximas, mesma
 * rota). O sistema so sugere: quem liga e a pessoa. Ao ligar, o combustivel da viagem passa a
 * ser a soma dos abastecimentos dela.
 *
 * Os filtros de base, periodo e mes sao os mesmos das outras telas do painel, lidos da query
 * string. O que e so desta tela (busca, "so os sem viagem", pagina) fica em estado local.
 */
import { useEffect, useState } from 'react'
import type { JSX } from 'react'
import { invalidar } from '../app/dados.ts'
import { useRegistros } from '../dashboard/carregar.ts'
import { EstadoDosRegistros } from '../dashboard/estado-dos-registros.tsx'
import {
  COLUNAS_DO_EXCEL_DE_ABASTECIMENTO,
  agruparAbastecimentos,
  filtrarLinhas,
  linhaDoExcelDeAbastecimento,
  totaisDeAbastecimento,
} from '../dashboard/abastecimentos.ts'
import type { FiltroDeVinculo, LinhaDeAbastecimento } from '../dashboard/abastecimentos.ts'
import { brl, diaMes, filtrarDados } from '../dashboard/dominio.ts'
import type { Item } from '../dashboard/dominio.ts'
import { FILTROS_PADRAO, OPCOES_DE_BASE, OPCOES_DE_PERIODO, rotuloDoPeriodo, BASES, useFiltros } from '../dashboard/filtros.ts'
import type { Filtros } from '../dashboard/filtros.ts'
import { baixarXlsx } from '../dashboard/relatorio.ts'
import { SeletorDeMes } from '../dashboard/seletor-de-mes.tsx'
import { Dialogo, useAvisos } from '../geist/formulario.tsx'
import { ChevronLeft, ChevronRight, Download, Filter, Plus } from '../geist/icones.tsx'
import {
  Badge,
  Botao,
  CabecalhoDeBloco,
  CabecalhoDePagina,
  Entrada,
  Estatistica,
  Grade,
  Seletor,
  Tabela,
  Td,
  Th,
  Vazio,
} from '../geist/primitivos.tsx'
import type { Opcao } from '../geist/primitivos.tsx'
import { listarViagensProvaveis, vincularAViagem } from '../js/abastecimentos-api.ts'
import type { ViagemProvavel } from '../js/abastecimentos-api.ts'

type Viagem = Extract<Item, { tipo: 'viagem' }>

const POR_PAGINA = 15

const OPCOES_DE_VINCULO: readonly Opcao<FiltroDeVinculo>[] = [
  { valor: 'todos', rotulo: 'Todos' },
  { valor: 'sem_viagem', rotulo: 'Sem viagem' },
  { valor: 'com_viagem', rotulo: 'Com viagem' },
]

const COLUNAS = ['Data', 'Base', 'Placa', 'Motorista', 'Rota', 'Viagem de origem', 'Posto', 'Litros', 'Total', 'Km', '']

function litros(valor: number): string {
  return valor.toLocaleString('pt-BR', { maximumFractionDigits: 1 })
}

function Linha({ linha, aoLigar }: {
  readonly linha: LinhaDeAbastecimento
  readonly aoLigar: (linha: LinhaDeAbastecimento) => void
}): JSX.Element {
  return (
    <tr>
      <Td><span className="g-l13m g-fraco">{diaMes(linha.data)}</span></Td>
      <Td>{linha.base || '·'}</Td>
      <Td><span className="g-l13m">{linha.placa || '·'}</span></Td>
      <Td>{linha.motorista || '·'}</Td>
      <Td>{linha.rota === '' ? <span className="g-fraco">sem rota</span> : linha.rota}</Td>
      <Td>
        {linha.viagemId === null
          ? <Badge rotulo="Sem viagem" cor="ambar" />
          : linha.viagem === ''
          ? <span className="g-fraco">viagem fora do período</span>
          : linha.viagem}
      </Td>
      <Td>
        {linha.postos.length === 0 ? <span className="g-fraco">·</span> : linha.postos.join(' · ')}
        {linha.paradas > 1 ? <span className="g-fraco">{` (${linha.paradas} paradas)`}</span> : null}
      </Td>
      <Td direita>{litros(linha.litros)}</Td>
      <Td direita><span className="g-forte">{brl(linha.total)}</span></Td>
      <Td direita>{linha.km === 0 ? '·' : linha.km.toLocaleString('pt-BR')}</Td>
      <Td direita>
        {linha.viagemId === null
          ? <Botao tipo="terciario" rotulo="Ligar a uma viagem" aoClicar={() => aoLigar(linha)} />
          : null}
      </Td>
    </tr>
  )
}

function textoDoPeriodoDaViagem(v: ViagemProvavel): string {
  return v.data_chegada === null || v.data_chegada === v.data_saida
    ? diaMes(v.data_saida)
    : `${diaMes(v.data_saida)} a ${diaMes(v.data_chegada)}`
}

function DialogoDeVinculo({ linha, aoFechar, aoLigado }: {
  readonly linha: LinhaDeAbastecimento
  readonly aoFechar: () => void
  readonly aoLigado: () => void
}): JSX.Element {
  const { avisar } = useAvisos()
  const [viagens, setViagens] = useState<readonly ViagemProvavel[] | null>(null)
  const [erro, setErro] = useState('')
  const [ligando, setLigando] = useState<string | null>(null)

  useEffect(() => {
    let atual = true
    void listarViagensProvaveis(linha.id).then(
      (lista) => {
        if (atual) setViagens(lista)
      },
      (falha: unknown) => {
        if (atual) setErro(falha instanceof Error ? falha.message : 'Não foi possível buscar as viagens.')
      },
    )
    return () => {
      atual = false
    }
  }, [linha.id])

  function ligar(viagem: ViagemProvavel): void {
    setLigando(viagem.id)
    void vincularAViagem(linha.id, viagem.id).then(
      (resultado) => {
        setLigando(null)
        avisar(`Ligado à viagem de ${textoDoPeriodoDaViagem(viagem)}. Combustível da viagem: ${brl(resultado.combustivel)}.`)
        aoLigado()
      },
      (falha: unknown) => {
        setLigando(null)
        avisar(falha instanceof Error ? falha.message : 'Não foi possível ligar.', 'erro')
      },
    )
  }

  return (
    <Dialogo
      aberto
      titulo="Ligar a uma viagem"
      subtitulo={`${linha.placa} · ${diaMes(linha.data)} · ${litros(linha.litros)} L · ${brl(linha.total)}`}
      largura={680}
      aoFechar={aoFechar}
      acoes={<Botao tipo="terciario" rotulo="Fechar" aoClicar={aoFechar} />}
    >
      <div className="g-l13 g-fraco">
        Viagens do mesmo veículo e da mesma base, da data do abastecimento ou perto dela. Ao ligar, o combustível
        da viagem passa a ser a soma dos abastecimentos dela.
      </div>
      {erro !== '' ? <div className="g-l14 g-tom-critico">{erro}</div> : null}
      {viagens === null && erro === '' ? <div className="g-l14">Buscando…</div> : null}
      {viagens !== null && viagens.length === 0
        ? (
          <Vazio
            icone={Plus}
            titulo="Nenhuma viagem provável"
            texto="Não há viagem desta placa perto desta data. Confira se a viagem já foi lançada."
            acao={<Botao rotulo="Lançar viagem" href="/registrar?tipo=viagem" />}
          />
        )
        : null}
      {viagens === null
        ? null
        : (
          <div className="g-linhas">
            {viagens.map((v) => (
              <div className="g-linha" key={v.id}>
                <div>
                  <div className="g-linha-rotulo g-l14 g-forte">
                    {`${textoDoPeriodoDaViagem(v)} · ${v.rota}`}
                    {v.mesma_rota ? <>{' '}<Badge rotulo="Mesma rota" cor="verde" comIcone={false} /></> : null}
                  </div>
                  <div className="g-linha-apoio g-l13">
                    {`${v.motorista} · `}
                    {v.dentro_do_periodo
                      ? 'o abastecimento caiu durante a viagem'
                      : `${v.dias_de_distancia} ${v.dias_de_distancia === 1 ? 'dia' : 'dias'} depois ou antes`}
                    {` · ${v.paradas_na_viagem} de 3 abastecimentos na viagem`}
                  </div>
                </div>
                <div className="g-rodape-acoes">
                  <Botao
                    tipo="primario"
                    rotulo={v.cabe ? 'Ligar' : 'Viagem cheia'}
                    desabilitado={!v.cabe}
                    carregando={ligando === v.id}
                    aoClicar={() => ligar(v)}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
    </Dialogo>
  )
}

export default function Abastecimentos(): JSX.Element {
  const [filtros, definirFiltros] = useFiltros()
  const registros = useRegistros()
  const { itens } = registros
  const { avisar } = useAvisos()
  const [busca, setBusca] = useState('')
  const [vinculo, setVinculo] = useState<FiltroDeVinculo>('todos')
  const [pagina, setPagina] = useState(1)
  const [ligando, setLigando] = useState<LinhaDeAbastecimento | null>(null)

  const noRecorte = filtrarDados(itens, filtros.base, filtros.periodo, filtros.mes)
  // A viagem de origem pode estar fora do periodo filtrado, entao a busca da viagem olha todas.
  const todasAsViagens = itens.filter((item): item is Viagem => item.tipo === 'viagem')
  const todas = agruparAbastecimentos(noRecorte, todasAsViagens)
  const totais = totaisDeAbastecimento(todas)
  const achadas = filtrarLinhas(todas, vinculo, busca)

  const paginas = Math.max(1, Math.ceil(achadas.length / POR_PAGINA))
  const atual = Math.min(pagina, paginas)
  const primeira = (atual - 1) * POR_PAGINA
  const naPagina = achadas.slice(primeira, primeira + POR_PAGINA)

  const irPara = (novos: Filtros): void => {
    setPagina(1)
    void definirFiltros(novos)
  }

  const exportar = async (): Promise<void> => {
    if (achadas.length === 0) {
      avisar('Não há abastecimentos neste recorte para exportar.', 'erro')
      return
    }
    const cabecalho = COLUNAS_DO_EXCEL_DE_ABASTECIMENTO.map(([value]) => ({ value, fontWeight: 'bold' as const }))
    try {
      await baixarXlsx(
        `abastecimentos-${filtros.base}-${filtros.mes ?? filtros.periodo}.xlsx`,
        [cabecalho, ...achadas.map(linhaDoExcelDeAbastecimento)],
        COLUNAS_DO_EXCEL_DE_ABASTECIMENTO.map(([, largura]) => largura),
      )
    } catch {
      avisar('Não foi possível gerar o Excel. Tente de novo.', 'erro')
    }
  }

  const tabela = (
    <>
      <CabecalhoDeBloco
        titulo="Abastecimentos do período"
        subtitulo={achadas.length === 0
          ? 'Nenhum abastecimento com este recorte'
          : `${primeira + 1}–${primeira + naPagina.length} de ${achadas.length}`}
      />
      <Tabela cabecalho={COLUNAS.map((coluna, i) => (
        <Th key={coluna || 'acoes'} direita={i >= 7}>
          {coluna === '' ? <span className="g-escondido">Ações</span> : coluna}
        </Th>
      ))}>
        {naPagina.length === 0
          ? <tr><Td colunas={COLUNAS.length} vazio>Sem abastecimentos no período</Td></tr>
          : naPagina.map((linha) => <Linha key={linha.id} linha={linha} aoLigar={setLigando} />)}
      </Tabela>
      <div className="g-paginacao">
        <span className="g-paginacao-conta g-l13">Página {atual} de {paginas}</span>
        <div className="g-paginacao-botoes">
          <Botao rotulo="Anterior" antes={ChevronLeft} aoClicar={() => setPagina(Math.max(1, atual - 1))} />
          <Botao rotulo="Próxima" depois={ChevronRight} aoClicar={() => setPagina(Math.min(paginas, atual + 1))} />
        </div>
      </div>
    </>
  )

  return (
    <EstadoDosRegistros registros={registros} titulo="Abastecimentos">
      <CabecalhoDePagina
        titulo="Abastecimentos"
        subtitulo={`${totais.quantidade} ${totais.quantidade === 1 ? 'abastecimento' : 'abastecimentos'} · ${rotuloDoPeriodo(filtros)} · ${BASES[filtros.base].naCasca}`}
        acoes={
          <>
            <Botao rotulo="Exportar Excel" antes={Download} aoClicar={() => void exportar()} />
            <Botao rotulo="Registrar abastecimento" tipo="primario" antes={Plus} href="/registrar?tipo=abastecimento" />
          </>
        }
      />

      <div className="g-barra">
        <Entrada
          marcador="Buscar placa, motorista, rota ou posto"
          largura={300}
          valor={busca}
          aoDigitar={(texto) => {
            setPagina(1)
            setBusca(texto)
          }}
        />
        <Seletor rotulo="Base" valor={filtros.base} opcoes={OPCOES_DE_BASE} aoEscolher={(base) => irPara({ ...filtros, base })} />
        <Seletor
          rotulo="Período"
          valor={filtros.periodo}
          opcoes={OPCOES_DE_PERIODO}
          aoEscolher={(periodo) => irPara({ ...filtros, periodo, mes: null })}
        />
        <SeletorDeMes itens={itens} filtros={filtros} aoEscolher={irPara} />
        <Seletor
          rotulo="Viagem"
          valor={vinculo}
          opcoes={OPCOES_DE_VINCULO}
          aoEscolher={(escolhido) => {
            setPagina(1)
            setVinculo(escolhido)
          }}
        />
        <span className="g-barra-vao" />
        <Botao
          nome="Limpar filtros"
          antes={Filter}
          aoClicar={() => {
            setBusca('')
            setVinculo('todos')
            irPara(FILTROS_PADRAO)
          }}
        />
      </div>

      <Grade
        celulas={[
          {
            col: [1, 4],
            linha: 1,
            conteudo: <Estatistica rotulo="Abastecimentos" valor={String(totais.quantidade)} apoio={`${litros(totais.litros)} L no recorte`} />,
          },
          {
            col: [4, 7],
            linha: 1,
            conteudo: <Estatistica rotulo="Total gasto" valor={brl(totais.total)} apoio="soma de todos os postos" />,
          },
          {
            col: [7, 10],
            linha: 1,
            conteudo: (
              <Estatistica
                rotulo="Sem viagem"
                valor={String(totais.semViagem)}
                apoio={totais.semViagem === 0
                  ? 'todos ligados a uma viagem'
                  : `${litros(totais.litrosSemViagem)} L fora do custo por km`}
              />
            ),
          },
          {
            col: [10, 13],
            linha: 1,
            conteudo: (
              <Estatistica
                rotulo="Sem rota"
                valor={String(todas.filter((l) => l.rota === '').length)}
                apoio="lançados sem escolher a rota"
              />
            ),
          },
          { col: [1, 13], linha: 2, rente: true, conteudo: tabela },
        ]}
      />

      {ligando === null
        ? null
        : (
          <DialogoDeVinculo
            linha={ligando}
            aoFechar={() => setLigando(null)}
            aoLigado={() => {
              setLigando(null)
              invalidar('registros')
            }}
          />
        )}
    </EstadoDosRegistros>
  )
}

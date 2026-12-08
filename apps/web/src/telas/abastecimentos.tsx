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
import { invalidar, useRecurso } from '../app/dados.ts'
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
import { Campo, Dialogo, TituloDeSecao, useAvisos } from '../geist/formulario.tsx'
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
import { definirRota, listarViagensParaEscolher, listarViagensProvaveis, vincularAViagem } from '../js/abastecimentos-api.ts'
import type { ViagemProvavel } from '../js/abastecimentos-api.ts'
import { obterCadastro } from '../js/cadastro-api.ts'
import type { RotaCadastro } from '../js/cadastro-api.ts'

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

function Linha({ linha, aoLigar, aoDefinirRota }: {
  readonly linha: LinhaDeAbastecimento
  readonly aoLigar: (linha: LinhaDeAbastecimento) => void
  readonly aoDefinirRota: (linha: LinhaDeAbastecimento) => void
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
          ? (
            <span className="g-rodape-acoes">
              <Botao tipo="terciario" rotulo="Definir rota" aoClicar={() => aoDefinirRota(linha)} />
              <Botao tipo="terciario" rotulo="Ligar a uma viagem" aoClicar={() => aoLigar(linha)} />
            </span>
          )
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

const SEM_ROTA = ''

/**
 * Escolher a rota de um abastecimento que nao tem viagem: uma das rotas ativas da mesma base.
 * So define a rota do abastecimento; nao liga a viagem nenhuma (para isso, "Ligar a uma viagem").
 */
function DialogoDeRota({ linha, rotas, aoFechar, aoSalvo }: {
  readonly linha: LinhaDeAbastecimento
  readonly rotas: readonly RotaCadastro[]
  readonly aoFechar: () => void
  readonly aoSalvo: () => void
}): JSX.Element {
  const { avisar } = useAvisos()
  const daBase = rotas
    .filter((r) => r.ativo && r.base === linha.base)
    .sort((a, b) => a.nome.localeCompare(b.nome))
  const atual = daBase.find((r) => r.nome === linha.rota)
  const [escolhida, setEscolhida] = useState(atual?.id ?? SEM_ROTA)
  const [salvando, setSalvando] = useState(false)

  function salvar(): void {
    setSalvando(true)
    void definirRota(linha.id, escolhida === SEM_ROTA ? null : escolhida).then(
      (resultado) => {
        setSalvando(false)
        avisar(resultado.rota === null ? 'Rota removida do abastecimento.' : `Rota definida: ${resultado.rota}.`)
        aoSalvo()
      },
      (falha: unknown) => {
        setSalvando(false)
        avisar(falha instanceof Error ? falha.message : 'Não foi possível definir a rota.', 'erro')
      },
    )
  }

  const opcoes: readonly Opcao[] = [
    { valor: SEM_ROTA, rotulo: 'Sem rota' },
    ...daBase.map((r) => ({ valor: r.id, rotulo: r.local ? `${r.nome} (local)` : r.nome })),
  ]

  return (
    <Dialogo
      aberto
      titulo="Definir a rota"
      subtitulo={`${linha.placa} · ${diaMes(linha.data)} · ${litros(linha.litros)} L · ${linha.base}`}
      aoFechar={aoFechar}
      acoes={
        <>
          <Botao tipo="terciario" rotulo="Cancelar" aoClicar={aoFechar} />
          <Botao tipo="primario" rotulo="Salvar rota" carregando={salvando} aoClicar={salvar} />
        </>
      }
    >
      <div className="g-l13 g-fraco">
        Só as rotas de {linha.base}. Isto define a rota do abastecimento; para ele contar no combustível de uma
        viagem, use "Ligar a uma viagem".
      </div>
      <Campo tipo="select" rotulo="Rota" opcoes={opcoes} valor={escolhida} aoMudar={setEscolhida} />
    </Dialogo>
  )
}

function descricaoDaDistancia(v: ViagemProvavel): string {
  if (v.dentro_do_periodo) return 'o abastecimento caiu durante a viagem'
  return `${v.dias_de_distancia} ${v.dias_de_distancia === 1 ? 'dia' : 'dias'} de diferença da data`
}

/** As viagens candidatas, com o botao de ligar. Serve tanto para as sugestoes quanto para a busca. */
function ListaDeViagens({ viagens, ligando, aoLigar }: {
  readonly viagens: readonly ViagemProvavel[]
  readonly ligando: string | null
  readonly aoLigar: (viagem: ViagemProvavel) => void
}): JSX.Element {
  return (
    <div className="g-linhas">
      {viagens.map((v) => (
        <div className="g-linha" key={v.id}>
          <div>
            <div className="g-linha-rotulo g-l14 g-forte">
              {`${textoDoPeriodoDaViagem(v)} · ${v.rota}`}
              {v.mesma_rota ? <>{' '}<Badge rotulo="Mesma rota" cor="verde" comIcone={false} /></> : null}
              {v.mesma_placa ? null : <>{' '}<Badge rotulo={`Outra placa: ${v.veiculo}`} cor="ambar" comIcone={false} /></>}
            </div>
            <div className="g-linha-apoio g-l13">
              {`${v.motorista} · ${v.mesma_placa ? '' : `${v.veiculo} · `}${descricaoDaDistancia(v)} · ${v.paradas_na_viagem} de 3 abastecimentos na viagem`}
            </div>
          </div>
          <div className="g-rodape-acoes">
            <Botao
              tipo="primario"
              rotulo={v.cabe ? 'Ligar' : 'Viagem cheia'}
              desabilitado={!v.cabe}
              carregando={ligando === v.id}
              aoClicar={() => aoLigar(v)}
            />
          </div>
        </div>
      ))}
    </div>
  )
}

/**
 * Ligar um abastecimento a uma viagem. Em cima, as SUGESTOES (mesma placa, datas perto); embaixo,
 * "Escolher outra viagem", para quando a sugestao nao faz sentido: qualquer data, com busca, e
 * tambem de outras placas. Quem abastece de vez em quando (a Imperatriz) tem abastecimento longe de
 * qualquer viagem, e a escolha e da pessoa. Ligar a viagem de OUTRA placa pede confirmacao.
 */
function DialogoDeVinculo({ linha, aoFechar, aoLigado, aoDefinirRota }: {
  readonly linha: LinhaDeAbastecimento
  readonly aoFechar: () => void
  readonly aoLigado: () => void
  readonly aoDefinirRota: () => void
}): JSX.Element {
  const { avisar } = useAvisos()
  const [sugestoes, setSugestoes] = useState<readonly ViagemProvavel[] | null>(null)
  const [erro, setErro] = useState('')
  const [ligando, setLigando] = useState<string | null>(null)
  const [escolhendo, setEscolhendo] = useState(false)
  const [busca, setBusca] = useState('')
  const [todasAsPlacas, setTodasAsPlacas] = useState(false)
  const [escolhas, setEscolhas] = useState<readonly ViagemProvavel[] | null>(null)
  /** A viagem de outra placa esperando a confirmacao. */
  const [confirmando, setConfirmando] = useState<ViagemProvavel | null>(null)

  useEffect(() => {
    let atual = true
    void listarViagensProvaveis(linha.id).then(
      (lista) => {
        if (atual) setSugestoes(lista)
      },
      (falha: unknown) => {
        if (atual) setErro(falha instanceof Error ? falha.message : 'Não foi possível buscar as viagens.')
      },
    )
    return () => {
      atual = false
    }
  }, [linha.id])

  // A lista de escolha recarrega ao mudar a busca ou o filtro de placa, com uma pausa para nao
  // buscar a cada letra.
  useEffect(() => {
    if (!escolhendo) return
    let atual = true
    const espera = setTimeout(() => {
      setEscolhas(null)
      void listarViagensParaEscolher(linha.id, { todasAsPlacas, busca }).then(
        (lista) => {
          if (atual) setEscolhas(lista)
        },
        (falha: unknown) => {
          if (atual) {
            setEscolhas([])
            setErro(falha instanceof Error ? falha.message : 'Não foi possível buscar as viagens.')
          }
        },
      )
    }, 250)
    return () => {
      atual = false
      clearTimeout(espera)
    }
  }, [escolhendo, linha.id, todasAsPlacas, busca])

  function ligar(viagem: ViagemProvavel, outraPlaca = false): void {
    // Viagem de outro veiculo: primeiro mostra o aviso, e so liga com a confirmacao.
    if (!viagem.mesma_placa && !outraPlaca) {
      setConfirmando(viagem)
      return
    }
    setConfirmando(null)
    setLigando(viagem.id)
    void vincularAViagem(linha.id, viagem.id, outraPlaca).then(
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
      largura={720}
      aoFechar={aoFechar}
      acoes={<Botao tipo="terciario" rotulo="Fechar" aoClicar={aoFechar} />}
    >
      <div className="g-l13 g-fraco">
        Ao ligar, o combustível da viagem passa a ser a soma dos abastecimentos dela. As sugestões são da mesma
        placa, com a data do abastecimento durante a viagem ou perto dela; se nenhuma faz sentido, escolha a viagem
        você mesma.
      </div>
      {erro !== '' ? <div className="g-l14 g-tom-critico">{erro}</div> : null}

      {confirmando === null
        ? null
        : (
          <div className="g-secao-apartada">
            <div className="g-l14 g-forte">Viagem de outra placa</div>
            <div className="g-l13">
              {`O abastecimento é do ${linha.placa} e a viagem é do ${confirmando.veiculo} (${textoDoPeriodoDaViagem(confirmando)} · ${confirmando.rota}). O combustível entra no custo da viagem do ${confirmando.veiculo}. Ligar mesmo assim?`}
            </div>
            <div className="g-secao-acoes">
              <Botao tipo="primario" rotulo="Ligar mesmo assim" aoClicar={() => ligar(confirmando, true)} />
              <Botao tipo="terciario" rotulo="Cancelar" aoClicar={() => setConfirmando(null)} />
            </div>
          </div>
        )}

      <TituloDeSecao titulo="Sugestões" subtitulo="Mesma placa e data perto" />
      {sugestoes === null && erro === '' ? <div className="g-l14">Buscando…</div> : null}
      {sugestoes !== null && sugestoes.length === 0
        ? <div className="g-l13 g-fraco">Nenhuma viagem desta placa perto desta data. Use "Escolher outra viagem" abaixo.</div>
        : null}
      {sugestoes !== null && sugestoes.length > 0
        ? <ListaDeViagens viagens={sugestoes} ligando={ligando} aoLigar={(v) => ligar(v)} />
        : null}

      <div className="g-secao-acoes">
        <Botao
          rotulo={escolhendo ? 'Esconder a escolha manual' : 'Escolher outra viagem'}
          aoClicar={() => setEscolhendo((atual) => !atual)}
        />
        <Botao tipo="terciario" rotulo="Definir só a rota" aoClicar={aoDefinirRota} />
      </div>

      {escolhendo
        ? (
          <>
            <TituloDeSecao titulo="Escolher outra viagem" subtitulo="As 40 mais recentes, de qualquer data" />
            <div className="g-barra">
              <Entrada
                marcador="Buscar rota, motorista, placa ou data (12/11)"
                largura={320}
                valor={busca}
                aoDigitar={setBusca}
              />
              <Seletor
                rotulo="Placas"
                valor={todasAsPlacas ? 'todas' : 'mesma'}
                opcoes={[
                  { valor: 'mesma', rotulo: `Só ${linha.placa}` },
                  { valor: 'todas', rotulo: 'Todas as placas' },
                ]}
                aoEscolher={(valor) => setTodasAsPlacas(valor === 'todas')}
              />
            </div>
            {escolhas === null ? <div className="g-l14">Buscando…</div> : null}
            {escolhas !== null && escolhas.length === 0
              ? (
                <Vazio
                  icone={Plus}
                  titulo="Nenhuma viagem encontrada"
                  texto="Nenhuma viagem com esse filtro. Tente 'Todas as placas', ou lance a viagem que falta."
                  acao={<Botao rotulo="Lançar viagem" href="/registrar?tipo=viagem" />}
                />
              )
              : null}
            {escolhas !== null && escolhas.length > 0
              ? <ListaDeViagens viagens={escolhas} ligando={ligando} aoLigar={(v) => ligar(v)} />
              : null}
          </>
        )
        : null}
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
  const [definindoRota, setDefinindoRota] = useState<LinhaDeAbastecimento | null>(null)
  const cadastro = useRecurso('cadastro', () => obterCadastro())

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
          : naPagina.map((linha) => (
            <Linha key={linha.id} linha={linha} aoLigar={setLigando} aoDefinirRota={setDefinindoRota} />
          ))}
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
            aoDefinirRota={() => {
              setDefinindoRota(ligando)
              setLigando(null)
            }}
          />
        )}

      {definindoRota === null
        ? null
        : (
          <DialogoDeRota
            linha={definindoRota}
            rotas={cadastro.dados?.rotas ?? []}
            aoFechar={() => setDefinindoRota(null)}
            aoSalvo={() => {
              setDefinindoRota(null)
              invalidar('registros')
            }}
          />
        )}
    </EstadoDosRegistros>
  )
}

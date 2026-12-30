# /// script
# requires-python = ">=3.11"
# dependencies = ["z3-solver"]
# ///
"""
As provas das regras que nenhum teste percorre por inteiro. Roda com `uv run verificar/provas.py`.

Cada regra aparece duas vezes. A de verdade prova que nao existe contraexemplo. O controle
estraga a regra de proposito e tem que achar um: prova que aceita tudo nao prova nada.

O que se prova e o modelo escrito aqui, e nao o TypeScript. O comentario de cada prova diz o
arquivo que ela copia, e os testes de propriedade ligam os dois.
"""
import sys
from datetime import date, timedelta
from itertools import permutations

from z3 import And, Bool, If, Implies, Int, Not, Or, Real, Solver, ToInt, ToReal, sat, unsat

falhas = 0


def anotar(nome, passou, detalhe=""):
    global falhas
    falhas += not passou
    print(f"{'ok   ' if passou else 'FALHA'} {nome}{'  ' + detalhe if detalhe else ''}")


def provar(nome, hipotese, tese, controle):
    """`controle` e uma hipotese estragada, com a qual a mesma tese tem que cair."""
    s = Solver()
    s.add(hipotese, Not(tese))
    anotar(nome, s.check() == unsat)
    c = Solver()
    c.add(controle, Not(tese))
    achou = c.check() == sat
    anotar("  controle estragado e pego", achou, str(c.model()) if achou else "")


# estoque-pneu-regras.ts, novoSaldo
saldo, q, novo = Int("saldo"), Int("quantidade"), Int("novo")
movimento = lambda guarda: And(saldo >= 0, q >= 0, Or(novo == saldo + q, novo == q, And(guarda, novo == saldo - q)))
provar("o saldo de pneus nunca fica negativo", movimento(q <= saldo), novo >= 0, movimento(True))

# calendario-preventiva.ts, mesesAteOProximo. Dividir tudo pelo ritmo deixa a conta linear:
# `folego` e km da regra sobre km por mes. Aritmetica exata, sem o arredondamento do float.
folego, prazo = Real("folego"), Int("prazo")
intervalo = If(folego < ToReal(prazo), folego, ToReal(prazo))
arredondado = ToInt(intervalo + 0.5)


def passo(limite):
    m = If(ToReal(arredondado) > folego * limite, ToInt(intervalo), arredondado)
    return If(m < 1, 1, m)


m = Int("meses")
regra = And(folego > 0, prazo >= 1)
tese = And(m >= 1, m <= prazo, Implies(m > 1, ToReal(m) <= folego * 1.025))
provar("a preventiva cai dentro do prazo e ate 2,5% alem do km", And(regra, m == passo(1.025)), tese, And(regra, m == passo(1.5)))

# calendario-preventiva.ts, depoisDe2027
atual, mes, ano = Int("atual"), Int("mes"), Int("ano")
conta = And(mes == (atual - 1) % 12 + 1, ano == 2027 + (atual - 1) / 12)
provar("o servico depois de 2027 cai num mes de 1 a 12, de 2028 em diante", And(atual > 12, conta), And(mes >= 1, mes <= 12, ano >= 2028), And(atual >= 12, conta))

# rotas-registros.ts (compara texto) contra `viagem_chegada_ordem_ck` (compara instante). Data em
# texto e monotona no dia, conferido dia a dia logo abaixo; daqui em diante a data e um inteiro.
dia, ultimo = date(1, 1, 1), date(9999, 12, 31)
anterior, monotona = "", True
while True:
    monotona = monotona and anterior < dia.isoformat()
    anterior = dia.isoformat()
    if dia == ultimo:
        break
    dia += timedelta(days=1)
anotar("AAAA-MM-DD em ordem de texto e a ordem do calendario, do ano 1 ao 9999", monotona)

d1, h1, m1, d2, h2, m2 = (Int(n) for n in ("dia_saida", "h_saida", "m_saida", "dia_chegada", "h_chegada", "m_chegada"))
com_hora, aceita_api, aceita_banco = Bool("com_hora"), Bool("aceita_api"), Bool("aceita_banco")
relogio = lambda teto: And(h1 >= 0, h1 <= teto, h2 >= 0, h2 <= teto, m1 >= 0, m1 < 60, m2 >= 0, m2 < 60)
texto = Or(d2 > d1, And(d2 == d1, Or(h2 > h1, And(h2 == h1, m2 >= m1))))
instante = d2 * 1440 + h2 * 60 + m2 >= d1 * 1440 + h1 * 60 + m1
regras = And(aceita_api == If(com_hora, texto, d2 >= d1), aceita_banco == If(com_hora, instante, d2 >= d1))
provar("a API e o banco concordam sobre chegada antes da saida", And(relogio(23), regras), aceita_api == aceita_banco, And(relogio(30), regras))

# registro.ts, atraso_min dentro de `viagem_janela_ck`
janela = (date(2100, 1, 1) - date(2020, 1, 1)).days
atraso = (d2 - d1) * 1440 + (h2 - h1) * 60 + (m2 - m1)
dentro = lambda dias: And(d1 >= 0, d1 <= dias, d2 >= 0, d2 <= dias, relogio(23))
provar("o atraso em minutos cabe no integer do Postgres", dentro(janela), And(atraso < 2**31, atraso >= -(2**31)), dentro(4100 * 366))

# acesso.ts, baseFixaCoerente, contra `user_papel_base_ck`. Papel: 0 admin, 1 gestor, 2 operador.
papel, tem_base, todas = Int("papel"), Bool("tem_base"), Bool("todas_as_bases")
banco = Or(And(papel == 0, Not(tem_base)), And(papel != 0, tem_base))
papeis = And(papel >= 0, papel <= 2)
provar("papel e base fixa: a API e o banco recusam os mesmos pares", And(papeis, todas == (papel == 0)), (todas != tem_base) == banco, And(papeis, todas == (papel <= 1)))


# Concorrencia: todas as ordens possiveis de poucos passos, em vez de sorteio.
def ordens(*atores):
    """Todas as intercalacoes que respeitam a ordem interna de cada ator."""
    rotulos = [i for i, ator in enumerate(atores) for _ in ator]
    for ordem in set(permutations(rotulos)):
        proximo = [0] * len(atores)
        saida = []
        for i in ordem:
            saida.append((i, atores[i][proximo[i]]))
            proximo[i] += 1
        yield saida


def etiqueta_velha(leitura):
    """Existe ordem em que o navegador guarda dado velho com a etiqueta que ainda vale?"""
    for ordem in ordens(leitura, ["A", "B", "A"]):
        tabelas, lido = {"A": 0, "B": 0}, {}
        for ator, passo_ in ordem:
            if ator == 1:
                tabelas[passo_] += 1
            elif passo_ == "revisao":
                lido["revisao"] = dict(tabelas)
            else:
                lido[passo_] = tabelas[passo_]
        if lido["revisao"] == tabelas and (lido["A"], lido["B"]) != (tabelas["A"], tabelas["B"]):
            return ordem
    return None


# rotas-registros.ts, GET /registros: revisao antes, e as tabelas em consultas separadas.
anotar("304 nunca esconde dado novo (revisao lida antes dos dados)", etiqueta_velha(["revisao", "A", "B"]) is None)
anotar("  controle estragado e pego", etiqueta_velha(["A", "B", "revisao"]) is not None, "revisao lida depois")


def saldo_negativo(com_trava):
    """Duas saidas de 3 com saldo 5. Com a trava, ler e gravar sao um passo so."""
    passos = ["tudo"] if com_trava else ["ler", "gravar"]
    for ordem in ordens(passos, passos):
        estoque, visto = 5, {}
        for ator, passo_ in ordem:
            if passo_ in ("ler", "tudo"):
                visto[ator] = estoque
            if passo_ in ("gravar", "tudo") and visto[ator] >= 3:
                estoque -= 3
        if estoque < 0:
            return ordem
    return None


# estoque-pneu.ts, registrarMovimentoDePneu
anotar("saidas simultaneas com a linha travada nao passam do saldo", saldo_negativo(True) is None)
anotar("  controle estragado e pego", saldo_negativo(False) is not None, "sem a trava")

# registros.ts, contextoPermitido, contra fecharMes. Aqui o contraexemplo e do codigo de hoje.
furo = next((o for o in ordens(["confere", "grava"], ["fecha"]) if [p for _, p in o] == ["confere", "fecha", "grava"]), None)
print(f"FURO  mes fechado aceita lancamento a caminho: {' -> '.join(p for _, p in furo)} (contraexemplos.test.ts)")

print(f"\n{falhas} falha(s)")
sys.exit(1 if falhas else 0)

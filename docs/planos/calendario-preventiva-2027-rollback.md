# Calendário de preventiva 2027: backup e rollback

Mudança de 17/12/2026. Aba "Calendário 2027" na Manutenção, só para a Raposa, só para a
preventiva de motor.

## O que muda

- **Banco: nada.** Sem migração, sem coluna nova, sem escrita. A aba só lê o que a tela de
  Manutenção já lê (plano de veículos e registros de manutenção).
- `apps/web/src/js/calendario-preventiva.ts` (novo): as contas do calendário e o plano da Raposa
  (regra de motor, km da última preventiva, ritmo de km por mês de cada placa).
- `apps/web/src/telas/manutencao.tsx`: a quinta aba e a tabela dela.
- `apps/web/src/geist/geist.css`: um bloco `.g-calendario` que aperta o espaçamento das células só
  nessa aba, para os doze meses caberem.
- `apps/web/test/calendario-preventiva.test.ts` (novo): 19 testes.

## Regras que o calendário usa (17/12/2026)

| Placas | Motor |
|---|---|
| SMO2J13, SMP6F86, SMW0B96, PTV0006 | 30.000 km ou 8 meses |
| ROW3A87 (VW, uso severo) | 20.000 km ou 8 meses |
| PTT0004, SMQ2I80 (Accelo) | 20.000 km ou 6 meses |

Vale o que vier primeiro. O mês de cada serviço sai do ritmo de km por mês de cada placa. Uma
preventiva de motor lançada em 2027 (tipo preventiva, serviço com "motor", "óleo" ou "preventiva
geral") vira "Feito" no mês dela e o próximo é recalculado a partir do km do registro.

## Antes de publicar (backup)

Cópia da tela anterior em `Desktop\CLAUDE\backup-manutencao-2026-11-05\etapa-calendario-2027\manutencao.tsx`.
Como não há migração, não precisa de ponto de restauração do banco.

## Como voltar atrás

1. **Rápido:** aba Actions, workflow `rollback`, Run workflow com `acao=voltar`. Volta ao deploy
   anterior; a aba some e nada no banco foi tocado. Depois do rollback a Vercel desliga a
   publicação automática: religar com `acao=religar`.
2. **Pelo código:** `git revert` do commit da mudança e push.
3. **Só a aba:** tirar `'Calendário 2027'` de `ABAS` e o último elemento de `tabelaDaAba` em
   `manutencao.tsx`.

## Limites conhecidos

- O plano (regra, km da última, ritmo) está no código, não no banco. Mudar uma regra ou o ritmo de
  uma placa exige alterar `PLANO_2027_RAPOSA` e publicar. Deixar editável na tela é uma etapa
  seguinte, que pediria migração.
- Baterias, pneus e suspensão não entram.
- O km previsto é estimativa; reavaliar todo mês com o km real.

## Acréscimo de 21/12/2026: calendário da Imperatriz

- Mesmo desenho da Raposa, sem migração de banco e sem escrita. `planoDaBase(base)` escolhe o plano.
- Regras: Cargo 18.000 km ou 6 meses (manual Ford, tabela severo/urbano; o modelo 2428 não consta no manual, só o 2429), VW 20.000 km ou 6 meses, Accelos 10.000 km ou 4 meses (regra dela; o manual permite 45.000 km).
- **O km de 16/12/2026 da Imperatriz é ESTIMADO** (último km + ritmo de 2026). A tela avisa. Trocar `kmBase` e `ritmo` em `PLANO_2027_IMPERATRIZ` quando o km real chegar.
- Backup: `Desktop\CLAUDE\backup-manutencao-2026-11-05\etapa-calendario-imperatriz`. Rollback igual ao da Raposa (workflow `rollback` ou `git revert`).

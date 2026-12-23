# Tela Previsão de custo: backup e rollback

Mudança de 23/12/2026, pedida pela Livia. Tela nova `/previsao` (menu Painel, só quem tem `veGestao`). **Sem banco e sem escrita**: só lê os registros.

- Novos: `apps/web/src/js/previsao-custo.ts` (contas), `apps/web/src/telas/previsao-custo.tsx`, `apps/web/test/previsao-custo.test.ts`.
- Alterados: `apps/web/src/app/rotas.ts`, `apps/web/src/app/caminhos.ts`, `apps/server/src/caminhos.ts` (uma entrada cada).
- Contas: média de combustível + diárias das viagens concluídas (com km e custo) da rota. Pedágio e manutenção não entram. O preço do litro informado corrige só o combustível, pela razão com o preço médio dos abastecimentos da base no recorte. Meta ≤ 7%.
- Backup: `Desktop\CLAUDE\backup-manutencao-2026-11-05\etapa-previsao-custo`.
- Voltar: workflow `rollback` com `acao=voltar` (depois `acao=religar`), ou `git revert` do commit.

# Tela Abastecimentos e ligação a viagens — o que muda e como voltar atrás

Mudança de dezembro/2026. **Sem migração**: nenhuma tabela ou coluna nova.

## O que entra
- **Tela Abastecimentos** (`/abastecimentos`, menu Painel): todos os abastecimentos, uma linha por
  abastecimento, com base, placa, motorista, **rota** e **viagem de origem**. Filtros de base, período
  e mês (os mesmos do painel), busca, "só os sem viagem" e Excel.
- **Ligar a uma viagem** (só no abastecimento sem viagem): o sistema **sugere** as viagens da mesma
  base e placa, com o abastecimento entre a saída e a chegada, ou de 1 dia antes a 14 dias depois;
  quem liga é a pessoa, com um clique. Rotas `GET /api/abastecimentos/:id/viagens-provaveis` e
  `POST /api/abastecimentos/:id/vincular`.

## Regras da ligação (tudo numa transação)
- Mesma base e mesma placa; senão, 400.
- Viagem sem abastecimento: o avulso passa a ser o da viagem (leva a rota e o motorista dela).
- Viagem que já tem abastecimento: as paradas do avulso se juntam às dela (máximo 3) e o cabeçalho
  do avulso sai do histórico, para não contar em dobro. Passou de 3, 400 com a frase.
- **O combustível da viagem passa a ser a soma dos abastecimentos dela**, substituindo o valor
  digitado antes. É o que o Registrar já faz quando há litros, e é o que entra no custo por km e por m².
- Deixa linhas em Atividades: uma no abastecimento ("Sem viagem → viagem de ...") e uma na viagem
  (combustível e abastecimentos, antes e depois).

## Risco
Médio-baixo. **Altera dados existentes**, mas só quando alguém confirma a ligação, uma por vez.
Nada é ligado sozinho. Ler a tela não altera nada.

## Backup
Ponto de restauração do Neon antes do deploy (Henrique). Os arquivos alterados estão em
`backup-manutencao-2026-11-05/etapa14-vinculo-abastecimento`.

## Como voltar atrás
1. **Reverter o commit**: a tela e as rotas somem. As ligações já feitas continuam no banco
   (são dados válidos: o abastecimento passa a ter `viagem_id`).
2. **Desfazer uma ligação** (não há botão "desligar" ainda). Ela guarda o antes e o depois em
   Atividades. Para uma viagem sem abastecimento anterior, em SQL:
   ```sql
   UPDATE abastecimento SET viagem_id = NULL WHERE id = '<id do abastecimento>';
   UPDATE viagem SET combustivel = <valor antigo> WHERE id = '<id da viagem>';
   ```
   O valor antigo do combustível está na linha da viagem em Atividades ("Combustível: 300 → 700").
   Quando as paradas foram **juntadas** ao abastecimento da viagem, o cabeçalho do avulso ficou apagado
   (`apagado_em`) e as paradas mudaram de dono: desfazer exige mover as paradas de volta, e deve ser
   feito com cuidado e backup.

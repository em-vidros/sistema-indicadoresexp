# O que o sistema promete

Cada regra tem um jeito de ser conferida:

- **Prova**: vale para todos os valores do modelo. `bun run provas` precisa do `uv` instalado e
  roda fora do `verificar`. O modelo é uma cópia da regra em Python, então mudar a regra no
  TypeScript pede mudar `verificar/provas.py`.
- **Propriedade**: vale para entradas sorteadas a cada execução do `bun run verificar`.
- **Exaustivo**: todos os casos foram percorridos.

## Vale hoje

| Regra | Como é conferida |
| --- | --- |
| O saldo de pneus nunca fica negativo, nem com saídas simultâneas | Prova e propriedade no banco |
| A soma do histórico de pneus é igual ao saldo | Propriedade no banco |
| A preventiva cai entre 1 mês e o prazo, e no máximo 2,5% além do km | Prova e propriedade |
| Preventiva lançada só faz o km do item subir | Propriedade no banco |
| A API e o banco concordam sobre chegada anterior à saída | Prova |
| O atraso é a diferença em minutos, nulo sem data prevista, e cabe no `integer` | Prova e propriedade no banco |
| Só admin fica sem base fixa, na API e no banco | Prova e exaustivo no banco |
| Resposta 304 nunca esconde dado novo, salvo colisão de hash de 64 bits | Prova das ordens possíveis e propriedade no banco |
| Editar a viagem deixa gravados os abastecimentos da última edição | Propriedade no banco |
| Custo zero só passa em rota local | Exaustivo nas rotas da Raposa |
| Campo trocado por outro valor nunca dá 500, fora o byte nulo | Propriedade no banco |
| Um convite tem um vencedor só | Exemplos com 2, 5 e 9 aceites simultâneos |
| Mês fechado recusa lançamento e reaberto aceita, com um pedido por vez | Propriedade no banco |
| Destino do login nunca sai do site, e caminho pedido nunca sai da pasta | Propriedade |
| Número escrito em pt-BR é lido com o mesmo valor | Propriedade |
| Data e hora aceitas existem no calendário e no relógio | Propriedade e exaustivo |

## Não vale hoje

Cada linha tem um `test.failing` em `contraexemplos.test.ts`. Ele reprova quando alguém consertar o
defeito, e aí perde o `.failing`.

| Regra quebrada | Menor caso | O que a pessoa vê |
| --- | --- | --- |
| "Esta semana" conta a semana inteira | Viagem de segunda-feira | No Brasil ela some da visão da semana, porque a data é lida em UTC e vira domingo às 21h |
| "Este mês" conta o mês inteiro | Viagem do dia 1 | Ela some do mês, pelo mesmo motivo |
| O gráfico põe a viagem na semana dela | Viagem de segunda-feira | Ela entra na semana anterior |
| Km rodado nunca é negativo | Saída com 1000 km e chegada com 900 | A viagem mostra -100 km |
| Mês fechado não recebe lançamento | Fechar o mês enquanto um lançamento está sendo gravado | O lançamento entra no mês fechado |
| Limpar hoje leva o abastecimento ligado à viagem | Abastecimento do dia seguinte, ligado à viagem | Ele continua na lista, ligado a uma viagem apagada |
| Combustível da viagem é a soma dos abastecimentos | Chamada direta à API com valores diferentes | A API grava os dois valores sem reclamar |
| Texto com byte nulo é recusado com 400 | `\0` na observação | Erro 500 |

## Sem teste de propriedade

Os consertos de aparência, CSS, infraestrutura e deploy não têm uma regra sobre dados para
sortear. Eles continuam cobertos pelos testes de exemplo, quando existem, e pela fumaça em produção.

# sistema-indicadoresexp

Monorepo Bun. O servidor é `server.ts`, a SPA é `apps/web`, o banco e as consultas são
`packages/db`.

## Publicar

O deploy de produção é `git push` na `main`, e quem publica é o GitHub Actions
(`.github/workflows/deploy.yml`). Pull request gera uma URL de preview. A `main` não é
protegida, então commit direto nela é o caminho normal.

```
bun run verificar    # fronteiras, telas, tipos e testes
git add -A && git commit -m "..." && git push
gh run watch
```

- Nunca rode a CLI da Vercel (`vercel`, `vercel deploy`, `vercel link`, `vercel pull`) nem peça
  conta, login ou token dela a ninguém.
- Push recusado por divergência: `git pull --rebase` e empurre de novo.
- Deploy quebrado: `gh run view --log-failed`, corrija e empurre. Se o erro for de token ou de
  projeto, avise o Henrique, porque os secrets `VERCEL_*` são dele.
- Todo push termina com cinco leituras contra a produção (`verificar/fumaca.sh`). Se elas
  reprovarem, o deploy já está no ar. Volte pela aba Actions, workflow `rollback`, na `main`, com
  `acao=voltar`. Depois disso push novo não publica até alguém rodar `acao=religar` com o deploy
  corrigido.
- Rollback não desfaz migração. Se a quebra veio dela, o conserto é outra migração.

## Mudar o banco

Altere `packages/db/src/schema`, rode `bun run db:generate` e `bun run db:migrate`, e commite a
migração junto com o código que a usa. O workflow a aplica na Neon de produção antes de publicar,
e se ela falhar nada vai ao ar. Não rode `db:migrate` contra produção nem peça isso ao Henrique.

- Sem Bun na máquina, commite só o schema. O workflow gera a migração e a commita na `main`, então
  faça `git pull --rebase` antes do próximo commit.
- A migração roda minutos antes do código novo e precisa funcionar com o que está no ar. Criar
  tabela, índice ou coluna que aceita nulo ou tem padrão é seguro. Apagar ou renomear vai em dois
  pushes: o primeiro para de usar, o segundo apaga.
- Não engula erro de tabela inexistente para contornar migração pendente. No Postgres a consulta
  que falha aborta a transação inteira, mesmo com o erro tratado no JavaScript.

## Rodar local

Copie `.env.example` para `.env.local` e para `.env.test.local`, que é o que o `bun test` lê.
Suba o Postgres 17 com `bun run banco` (Podman) ou com Docker:

```
docker run -d --name indicadores-pg -e POSTGRES_USER=indicadores -e POSTGRES_PASSWORD=indicadores_dev -e POSTGRES_DB=indicadores -p 127.0.0.1:5433:5432 postgres:17-alpine
```

Para o `bun run dev`, rode uma vez `bun run db:migrate` e `bun run db:seed`. Os testes criam e
semeiam os próprios bancos e recusam host remoto.

As variáveis de produção ficam na Vercel. Nunca crie um `.env` de produção aqui.

## Regras do sistema

`docs/invariantes.md` lista o que o sistema promete e como cada promessa é conferida. Defeito
consertado vira teste de propriedade em `propriedades*.test.ts`. Defeito conhecido e ainda aberto
fica em `contraexemplos.test.ts`.

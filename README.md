# Mise

Painel em Next.js com PostgreSQL. Em desenvolvimento.

## Requisitos

- Node.js 24 (versão em `.nvmrc`). Com nvm: `nvm install 24` e `nvm use 24`.
- Docker com Docker Compose, em execução.

## Como rodar

1. Instale as dependências:

   ```sh
   npm ci
   ```

2. Crie o arquivo de ambiente a partir do exemplo:

   ```sh
   cp .env.example .env
   ```

   No Prompt de Comando do Windows, use `copy .env.example .env`.

3. Suba o banco, aplique as migrações, libere o acesso da aplicação e crie duas lojas de exemplo:

   ```sh
   docker compose up -d --wait
   npm run db:migrate
   npm run db:runtime-login
   npm run db:seed
   ```

4. Inicie o painel:

   ```sh
   npm run dev
   ```

Abra http://localhost:3000. A rota `http://localhost:3000/api/health` deve responder `{"status":"ok"}`.

Se o seu `.env` é de uma versão anterior, copie de novo o `.env.example`.

O banco local usa a porta `55432`, só em `127.0.0.1`, para não disputar com outro PostgreSQL da máquina. Para parar, use `docker compose down`. Com `-v`, os dados locais também são apagados.

## Como testar

```sh
npm run format:check
npm run lint
npm run typecheck
npm test
npm run test:integration
```

`npm run test:integration` precisa do banco em execução e preparado pelo passo 3. Os outros não precisam. Para corrigir a formatação, use `npm run format`.

## Como gerar o build

```sh
npm run build
npm start
```

O build não precisa de banco nem de segredos.

## Banco e isolamento entre lojas

- As tabelas ficam no schema `app`, com segurança por linha (RLS): cada usuário só alcança a própria loja.
- A aplicação usa o papel `app_runtime`, que não é dono das tabelas e não cria nem apaga lojas.
- A migração cria `app_runtime` sem login. O comando `npm run db:runtime-login` libera o login com a senha de `DATABASE_URL`. Ele e o `npm run db:seed` só funcionam em banco local.
- Migrações e operações administrativas usam outro papel, que precisa de `BYPASSRLS` ou de superusuário para alcançar os dados.
- No código, use sempre `withUserStore`, de `src/server/with-store.ts`, para acessar dados de loja. Ele recusa a conexão se o papel não for `app_runtime` ou se tiver privilégios extras. Só esse arquivo pode importar `db.ts`.

## Variáveis de ambiente

| Nome                     | Uso                                             |
| ------------------------ | ----------------------------------------------- |
| `DATABASE_URL`           | Conexão da aplicação, com o papel `app_runtime` |
| `DATABASE_MIGRATION_URL` | Conexão das migrações. A aplicação nunca usa    |

Nunca envie o arquivo `.env` para o repositório.

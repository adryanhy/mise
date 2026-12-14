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

3. Suba o banco e aplique as migrações:

   ```sh
   docker compose up -d --wait
   npm run db:migrate
   ```

4. Inicie o painel:

   ```sh
   npm run dev
   ```

Abra http://localhost:3000. A rota `http://localhost:3000/api/health` deve responder `{"status":"ok"}`.

O banco local usa a porta `55432`, só em `127.0.0.1`, para não disputar com outro PostgreSQL da máquina. Para parar, use `docker compose down`. Com `-v`, os dados locais também são apagados.

## Como testar

```sh
npm run format:check
npm run lint
npm run typecheck
npm test
npm run test:integration
```

`npm run test:integration` precisa do banco em execução. Os outros não precisam. Para corrigir a formatação, use `npm run format`.

## Como gerar o build

```sh
npm run build
npm start
```

O build não precisa de banco nem de segredos.

## Variáveis de ambiente

| Nome           | Uso                      |
| -------------- | ------------------------ |
| `DATABASE_URL` | Conexão com o PostgreSQL |

Nunca envie o arquivo `.env` para o repositório.

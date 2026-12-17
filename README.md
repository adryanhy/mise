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

4. Suba o login local (Supabase) e crie uma conta de teste com a loja dela:

   ```sh
   npm run auth:start
   npm run user:create
   ```

   O primeiro comando baixa as imagens na primeira vez. O segundo pergunta e-mail, nome da loja e senha, que não aparece na tela.

5. Inicie o painel:

   ```sh
   npm run dev
   ```

Abra http://localhost:3000, o endereço de `APP_URL`, e entre com a conta criada. A rota `http://localhost:3000/api/health` deve responder `{"status":"ok"}`.

Se o seu `.env` é de uma versão anterior, copie de novo o `.env.example`.

O banco local usa a porta `55432`, só em `127.0.0.1`, para não disputar com outro PostgreSQL da máquina. Para parar, use `docker compose down`. Com `-v`, os dados locais também são apagados.

O Supabase local roda separado desse banco e só cuida do login. Ele usa as portas `55421`, `55422` e `55424` e para com `npm run auth:stop`. O Supabase abre essas portas para a rede da máquina, com chaves padrão conhecidas: use só dados de exemplo e pare o serviço quando não estiver usando.

Os e-mails locais não saem da máquina: abra http://localhost:55424 para ler. O link de recuperação de senha aponta para http://localhost:3000. Se o Supabase local já estava em execução antes de uma mudança em `supabase/`, pare e suba de novo.

## Como testar

```sh
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
npm run test:integration
```

`npm run test:integration` testa o build gerado logo antes e precisa do banco e do login em execução (passos 3 e 4). Os outros não precisam. Para corrigir a formatação, use `npm run format`.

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
- No código, use sempre `withUserStore`, de `src/server/with-store.ts`, para acessar dados de loja. Ele recusa a conexão se o papel não for `app_runtime`, se tiver privilégios extras ou se for dono de algum objeto do banco. Só esse arquivo pode importar `db.ts`.
- Em `src/`, só `with-store.ts` pode usar `set_config`, `$queryRawUnsafe`, `$executeRawUnsafe`, `Prisma.raw` e `Prisma.sql` chamado como função. O lint recusa o resto. A forma ``Prisma.sql`...` `` continua permitida.
- Produtos e preços passam só por `src/server/catalog/products.ts`. Nada é apagado: produtos e variações são desativados.

## Login e sessão

- Não há cadastro aberto. As contas nascem só por `npm run user:create`, que funciona apenas em ambiente local.
- Toda página, ação e rota do painel chama `requireUser`, de `src/server/auth.ts`, ou uma função que a chama. O layout e o `src/proxy.ts` não substituem essa verificação. A única exceção é `signOut`: ela só retira acesso e precisa apagar a sessão do navegador mesmo com o Supabase fora do ar.
- O `userId` de `withUserStore` vem sempre de `requireUser`, nunca do navegador.
- Os cookies de sessão são `HttpOnly`, `SameSite=Lax` e, fora de `npm run dev`, `Secure`. Nenhum código no navegador lê os tokens.
- O formulário de login envia para `POST /api/auth/login`, e só esse endereço exato recebe senhas. Não crie ações de servidor que recebam dados de quem não entrou: elas respondem em qualquer página. Rotas públicas novas devem usar `readJsonRequest`, de `src/server/json-request.ts`, que confere caminho, origem, tipo e tamanho.
- O `src/proxy.ts` confere a assinatura do cookie de sessão antes de qualquer chamada ao Supabase e retira o cookie recusado do pedido. A lista de chaves públicas (`src/server/auth-keys.ts`) é buscada só pela idade dela. A troca da chave está em `docs/deploy.md`.
- A recuperação de senha responde sempre igual, com ou sem conta, e só depois chama o Supabase. O intervalo de 5 minutos por conta é do próprio Supabase (`supabase/config.toml`).
- O código do link fica depois do `#`, então não chega ao servidor ao abrir a página. A tela o tira da barra, guarda só na memória e o envia junto com a senha nova. Abrir o link não gasta o código.
- A troca (`src/server/reset-password.ts`) encerra todas as sessões da conta, mesmo quando a troca falha, e não abre nenhuma. Só responde sucesso se o encerramento for confirmado.
- A chave administrativa do Supabase não entra no `.env`: o script a lê do Supabase local.

## Configurações da loja

- A tela e o servidor usam a mesma validação, em `src/lib/validation/store-settings.ts`. Valores em dinheiro são centavos inteiros, e percentuais são pontos-base.
- Taxa de entrega nula significa que a loja só oferece retirada. Taxa `0` é entrega grátis.
- A chave Pix é dado sensível e não pode aparecer em log, erro ou teste com dado real. Por isso, `next.config.ts` desliga o registro dos argumentos das ações em `npm run dev`.

## Catálogo

- A tela e o servidor usam a mesma validação, em `src/lib/validation/product.ts`: até 50 variações por produto. `product-form.ts` converte o formulário.
- Todo texto escrito pela loja passa por `src/lib/validation/text.ts`, que recusa caracteres que escondem ou invertem texto. Campos novos devem usar a mesma função.

## Capacidade e horários

- Datas e horas de negócio seguem `America/Sao_Paulo`, em `src/lib/business-date.ts`. O relógio entra como parâmetro, para testar viradas de dia sem depender do fuso do servidor.
- O limite do dia é a exceção da data ou, sem ela, o do dia da semana. Limite nulo, limite `0` ou dia sem horário fecha o dia. Uma exceção troca só o limite, nunca o horário.
- No modo `orders`, cada pedido ocupa 1 vaga. No modo `units`, ocupa a soma de quantidade × peso copiado no pedido. Pedidos cancelados não contam.
- Mudar limite, horário, peso ou modo nunca altera pedidos já aceitos. Trocar o modo com datas acima do limite pede confirmação da lista calculada no servidor.
- As gravações de horários, exceções e preços usam a trava da loja (`src/server/store/lock.ts`), a mesma da reserva de pedidos.
- `src/server/schedule/availability.ts` não chama IA: confere uma data, acha a próxima livre em até 90 dias e simula a troca de modo sem gravar.
- A tela fica em `src/app/(panel)/capacidade/`, e `src/lib/validation/schedule-form.ts` converte o formulário. Limite em branco ou dia sem horário é "sem atendimento", e nenhuma exceção abre a data. Limite `0` com horário é "fechado", e uma exceção pode abrir uma data.
- Ao trocar o modo, o servidor calcula a lista com os limites enviados junto, não com os gravados. A tela mostra a lista que ele devolveu e reenvia essa mesma lista na confirmação. Se a lista mudou nesse meio-tempo, o servidor recusa e a tela pede nova confirmação.
- Salvar com uma versão antiga dos horários (outra aba) não grava nada e oferece recarregar.

## Reserva de pedidos

- `src/server/orders/reserve.ts` é o único caminho que cria pedidos. Trava a loja e só depois lê limite, preços, taxa e ocupação, tudo na mesma transação e sem chamada de rede.
- Preço, nome, peso, taxa e percentual do sinal vêm do banco e são copiados no pedido. O total é itens + taxa; o sinal é total × pontos-base ÷ 10000, com meio centavo para cima.
- A mesma chave de aceite com os mesmos dados devolve o pedido existente; com outros dados, `KEY_REUSED`.
- Espera pela trava passa de 5 s → `ReservationBusyError`, que pode ser repetida.
- O papel do app só insere as colunas que a reserva preenche: situação e datas de criação ficam com o banco.

## Variáveis de ambiente

| Nome                       | Uso                                                           |
| -------------------------- | ------------------------------------------------------------- |
| `DATABASE_URL`             | Conexão da aplicação, com o papel `app_runtime`               |
| `DATABASE_MIGRATION_URL`   | Conexão das migrações. A aplicação nunca usa                  |
| `APP_URL`                  | Endereço público do site. O login só aceita envios dele       |
| `SUPABASE_URL`             | Endereço do Supabase Auth. Sem HTTPS, só em ambiente local    |
| `SUPABASE_PUBLISHABLE_KEY` | Chave publicável. A aplicação recusa uma chave administrativa |

Nunca envie o arquivo `.env` para o repositório.

## Publicação

Cada merge na `main` é publicado na Vercel depois do CI, com as migrações antes do código novo. Os passos, os segredos e como voltar versão estão em `docs/deploy.md`.

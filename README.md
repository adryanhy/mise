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

O Supabase local roda separado desse banco e só cuida do login. Ele usa as portas `25421`, `25422` e `25424` e para com `npm run auth:stop`. O Supabase abre essas portas para a rede da máquina, com chaves padrão conhecidas: use só dados de exemplo e pare o serviço quando não estiver usando.

Os e-mails locais não saem da máquina: abra http://localhost:25424 para ler. O link de recuperação de senha aponta para http://localhost:3000. Se o Supabase local já estava em execução antes de uma mudança em `supabase/`, pare e suba de novo.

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

- A tela e o servidor usam a mesma validação, em `src/lib/validation/store-settings.ts`. Salvar com uma versão antiga (outra aba) não grava nada e oferece recarregar.
- Todo texto escrito pela loja passa por `src/lib/validation/text.ts`, que recusa caracteres que escondem ou invertem texto. Campos novos devem usar a mesma função.
- Dado pessoal não pode aparecer em log, erro ou teste com dado real. Por isso, `next.config.ts` desliga o registro dos argumentos das ações em `npm run dev`.

## Horários

- Datas e horas de negócio seguem `America/Sao_Paulo`, em `src/lib/business-date.ts`. O relógio entra como parâmetro, para testar viradas de dia sem depender do fuso do servidor.
- Cada dia da semana tem início e fim. Dia sem os dois fica fechado.
- Feriado nacional conta como dia fechado. A lista fica em `src/lib/holidays.ts`, com 2026 e 2027: inclua cada ano novo antes de ele começar.
- `src/server/schedule/availability.ts` diz se uma data e uma hora estão dentro do horário e ainda não passaram. Não lê o banco nem o relógio.
- As gravações de horários usam a trava da loja (`src/server/store/lock.ts`).
- A tela fica em `src/app/(panel)/clinica/horarios/`, e `src/lib/validation/schedule-form.ts` converte o formulário.
- Salvar com uma versão antiga dos horários (outra aba) não grava nada e oferece recarregar.

## Clínica

- A loja (`store`) é a clínica. Profissionais, procedimentos, pacotes, clientes, atendimentos, conversas e mensagens têm a loja em todas as chaves: uma linha nunca aponta para outra loja.
- O banco recusa dois atendimentos ativos (`pending` ou `confirmed`) do mesmo profissional no mesmo horário, atendimento que atravessa a meia-noite de `America/Sao_Paulo` e profissional que não faz o procedimento. Procedimento sem profissional não pode ser agendado.
- A trava de horário usa a extensão `btree_gist` do PostgreSQL, criada pela migração no schema `extensions`.
- A aplicação lê tudo da própria loja. No dia a dia, só grava clientes, atendimentos, conversas, mensagens, o endereço e o catálogo (profissionais, procedimentos e pacotes). Apagar clientes, atendimentos, conversas e mensagens fica para o "Recomeçar demo", com uma exceção: a recepção desfaz um agendamento pendente que ela fez há menos de 10 segundos, junto com a cliente nova salva com ele. O banco confere a origem, o status, o lembrete e o tempo.
- Só os dados de exemplo têm datas passadas. O resto do código usa o relógio do servidor: `book` recusa horário que passou, e nenhuma data de criação vem do navegador ou da IA. O banco não confere isso, porque o mesmo papel grava os exemplos.
- As leituras ficam em `src/server/clinic/catalog.ts` e só devolvem o que está ativo, menos `getEditableCatalog`: ela é das telas de edição e traz também os desativados, quantos atendimentos futuros cada um tem e se já teve algum. O atendente nunca usa essa.
- `src/server/clinic/edit.ts` cria, edita, desativa e apaga o catálogo, em qualquer loja. Procedimento ou profissional com algum atendimento, passado ou futuro, não pode ser apagado (`HAS_APPOINTMENTS`), só desativado. O banco também recusa. Quem deixa de fazer um procedimento fica com o par desativado (`procedure_professional.active`) se já tiver atendimento dele; sem atendimento, o par é apagado. O que está desativado não é oferecido nem agendado, e os atendimentos marcados continuam.
- `src/server/schedule/slots.ts` calcula os horários livres por procedimento e profissional, os próximos dias com vaga e os dias em que a clínica abre.
- `src/server/schedule/book.ts` grava o atendimento e muda o status. Ele confere de novo o horário com a trava da loja: de duas marcações ao mesmo tempo, uma recebe `SLOT_TAKEN`. Só aceita horários que `freeSlots` oferece.

## Recomeçar demo

- A ação `resetDemo`, em `src/app/(panel)/demo-actions.ts`, apaga os dados da loja do usuário e recria o exemplo de `src/server/demo/seed-estetica.ts`, numa transação só: se algo falhar, nada muda. A loja e o acesso do usuário continuam.
- Só funciona com `DEMO_MODE="true"` e numa loja marcada com `store.is_demo`. Sem um dos dois, responde `DISABLED` e não apaga nada.
- O banco também confere: sem `is_demo`, a aplicação não apaga clientes, atendimentos, conversas nem mensagens, mesmo com `DEMO_MODE` ligado. A aplicação não consegue mudar essa marca. `npm run db:seed` marca as lojas de exemplo locais; em produção, o passo manual está em [docs/deploy.md](docs/deploy.md#ligar-a-demonstração).
- As mensagens de uma loja de demonstração são apagadas depois de 24 horas, por um job do banco que roda de hora em hora, ou no próximo "Recomeçar demo". Clientes sem atendimento nem conversa também. O banco local não tem o job: nele, a limpeza acontece quando alguém escreve como cliente. Uma loja sem a marca guarda tudo.
- Nunca marque uma loja com dado real de clientes: qualquer usuário dela pode apagar tudo.
- A agenda é relativa a hoje. Em dia fechado, os exemplos de hoje vão para o próximo dia aberto. Uma falta só existe num horário que passou: antes das 9h e em dia fechado, ela vai para o último dia aberto.

## Ações do painel

- As telas usam só as ações de `src/app/(panel)/demo-actions.ts`. As entradas, as respostas e os limites estão em [docs/demo-contracts.md](docs/demo-contracts.md).
- **Modo apresentação:** em Clínica > Demonstração, "Abrir modo apresentação" mostra a conversa da cliente ao lado do painel, a partir de 1280 px de largura. Só existe com `DEMO_MODE="true"`, numa loja marcada com `is_demo`, e pede login. Termina ao fechar o navegador ou em "Sair do modo apresentação".

## Textos por segmento

- As palavras que mudam por segmento ficam em `src/lib/terms/segments.json`. No código, use `getTerms(segment).t("cliente")`, nunca a palavra.
- Segmento, chave ou valor que falta gera erro em desenvolvimento e nos testes. Em produção, entra o texto do segmento padrão.

## Variáveis de ambiente

| Nome                       | Uso                                                                         |
| -------------------------- | --------------------------------------------------------------------------- |
| `DATABASE_URL`             | Conexão da aplicação, com o papel `app_runtime`                             |
| `DATABASE_MIGRATION_URL`   | Conexão das migrações. A aplicação nunca usa                                |
| `APP_URL`                  | Endereço público do site. O login só aceita envios dele                     |
| `SUPABASE_URL`             | Endereço do Supabase Auth. Sem HTTPS, só em ambiente local                  |
| `SUPABASE_PUBLISHABLE_KEY` | Chave publicável. A aplicação recusa uma chave administrativa               |
| `DEMO_MODE`                | Opcional. Com `true`, libera o "Recomeçar demo", que apaga dados            |
| `ANTHROPIC_API_KEY`        | Opcional. Chave da IA do atendente. Sem ela, a conversa vai para a recepção |
| `AI_MODEL`                 | Opcional. Modelo do atendente. O padrão é `claude-haiku-5-5`                |
| `AGENT_DAILY_LIMIT`        | Opcional. Respostas do atendente por loja, por dia. O padrão é 200          |

Nunca envie o arquivo `.env` para o repositório.

## Atendente com IA

- O código fica em `src/server/agent/`. A IA só age pelas ferramentas de `tools.ts`, sempre para a cliente da conversa, e só agenda um horário que o atendente já escreveu e a cliente aceitou.
- `sendReminder` escreve o lembrete na conversa e pergunta se a cliente confirma. Logo depois de um agendamento da recepção, a mensagem tem outro texto e segue as mesmas regras. A resposta só muda o último atendimento lembrado, enquanto estiver pendente. Uma resposta clara vale mesmo se a IA esquecer a ferramenta. Um "não vou" cancela e passa a conversa para a recepção. Se não ficar claro, o atendente pergunta de novo.
- O agendamento, a confirmação ou o cancelamento e o texto que avisa a cliente são gravados juntos: ou os dois, ou nenhum. O servidor escreve esse texto, e a IA não é chamada de novo.
- Se a cliente aceitou com clareza o horário oferecido, o servidor agenda mesmo que a IA esqueça a ferramenta. Se a IA escrever "agendado" sem nada na agenda, a cliente recebe a pergunta de novo, uma vez, e depois a recepção.
- Cada loja tem um limite de respostas por dia (`AGENT_DAILY_LIMIT`). Acima dele, a conversa vai para a recepção sem chamar a IA. O limite conta respostas, e cada uma pode fazer até 5 chamadas à IA: com 200, são no máximo 1.000 por dia. O "Recomeçar demo" não zera a conta.
- Antes de enviar, o servidor confere os nomes de profissionais, e o procedimento da pergunta final, com o catálogo. Um nome que não existe passa a conversa para a recepção.
- Vão para a Anthropic: as últimas 20 mensagens da conversa e os dados da clínica. Nome e telefone da cliente, do cadastro, não vão. Nada da conversa entra no log.
- Avaliação manual, com a chave real e custo de centavos, no banco local: `npm run agent:eval`. Ela não roda no CI. Passe `ANTHROPIC_API_KEY` só pelo ambiente.

## Publicação

Cada merge na `main` é publicado na Vercel depois do CI, com as migrações antes do código novo. Os passos, os segredos e como voltar versão estão em `docs/deploy.md`.

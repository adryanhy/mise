# Publicação

Cada merge na `main` é publicado sozinho pelo workflow `.github/workflows/deploy.yml`, depois que o CI passa nesse commit. A ordem é sempre a mesma:

1. Liga o projeto `mise` da Vercel. Na primeira vez, o projeto é criado aqui.
2. Confere se as 4 variáveis do site existem. Faltou uma: para sem migrar e sem publicar.
3. Aplica as migrações no banco.
4. Gera o build e publica em produção.
5. Confere `APP_URL/api/health` por até 1 minuto. Sem resposta saudável, o job fica vermelho.

Uma migração que falha impede a publicação. Só há uma publicação por vez, e nenhuma cancela a outra. Só o topo da `main` é publicado: um commit que deixou de ser o topo termina verde, sem migrar e sem publicar, com um aviso no resumo do job.

A publicação pelo Git fica desligada em `vercel.json`. Não use o botão "Import" da Vercel: ele publicaria sem migrar.

## O que fica onde

| Onde                               | Nome                       | Tipo               | Valor                                                                                                                                                                                                          |
| ---------------------------------- | -------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub, Environment `production`   | `VERCEL_TOKEN`             | Segredo            | Token da Vercel, só do time do projeto, com validade                                                                                                                                                           |
| GitHub, Environment `production`   | `DATABASE_MIGRATION_URL`   | Segredo            | Endereço "Session pooler" do Supabase (porta 5432), usuário `postgres.<ref>`, com `?schema=app` no final                                                                                                       |
| GitHub, Environment `production`   | `VERCEL_SCOPE`             | Variável           | Identificador (slug) do time da Vercel                                                                                                                                                                         |
| Vercel, projeto `mise`, Production | `APP_URL`                  | Variável           | Endereço público do site, com `https` e sem barra no final. Não marque como Sensitive: o workflow precisa ler                                                                                                  |
| Vercel, projeto `mise`, Production | `DATABASE_URL`             | Variável Sensitive | Endereço "Transaction pooler" do Supabase (porta 6543), usuário `app_runtime.<ref>`, com `?schema=app`                                                                                                         |
| Vercel, projeto `mise`, Production | `SUPABASE_URL`             | Variável           | `https://<ref>.supabase.co`                                                                                                                                                                                    |
| Vercel, projeto `mise`, Production | `SUPABASE_PUBLISHABLE_KEY` | Variável           | Chave publicável (`sb_publishable_...`). Nunca a chave secreta                                                                                                                                                 |
| Vercel, projeto `mise`, Production | `DEMO_MODE`                | Variável           | Opcional. `true` libera o "Recomeçar demo", que apaga os dados da loja. Só vale para a loja marcada em "Ligar a demonstração". Com outro valor além de `true` e `false`, o site publica, mas responde com erro |
| Vercel, projeto `mise`, Production | `ANTHROPIC_API_KEY`        | Variável Sensitive | Opcional. Chave da API da Anthropic. Sem ela, o site funciona e toda conversa vai para a recepção                                                                                                              |
| Vercel, projeto `mise`, Production | `AI_MODEL`                 | Variável           | Opcional. Modelo do atendente. Sem ela, `claude-haiku-5-5`                                                                                                                                                     |
| Vercel, projeto `mise`, Production | `AGENT_DAILY_LIMIT`        | Variável           | Opcional. Respostas do atendente por loja, por dia. Sem ela, 200. Com um valor que não é número, o site publica, mas responde com erro                                                                         |

- `DATABASE_MIGRATION_URL` existe só no GitHub. Nunca vai para a Vercel.
- A aplicação conecta só como `app_runtime`.
- Os endereços do banco são copiados do botão "Connect" do Supabase. Não acrescente `sslmode`: com o Supabase, a conexão sempre usa TLS e confere o certificado com `prisma/supabase-ca.crt`, a autoridade pública do Supabase (válida até 2031).

## Primeira publicação

Faça nesta ordem. "Dono" cria tudo que tem segredo; "CTO" faz os ajustes sem segredo.

1. **CTO, GitHub:** em Settings, Environments, crie `production`. Em "Deployment branches and tags", escolha "Selected branches" e só a `main`. Crie a variável `VERCEL_SCOPE`. Confira também que a `main` exige pull request com aprovação e o CI verde e não aceita push direto. Sem isso, não grave nenhum segredo: quem envia código para a `main` consegue ler o segredo das migrações.
2. **Dono, Vercel:** em Account Settings, Tokens, crie um token com escopo só no time e com validade. Grave como segredo `VERCEL_TOKEN` no Environment `production`.
3. **Dono, Supabase:** confira, no SQL Editor, que o papel das migrações passa pelo RLS forçado: `SELECT rolbypassrls FROM pg_roles WHERE rolname = 'postgres';` deve responder `true`. Se responder `false`, pare e avise o CTO.
4. **Dono, Supabase:** em Database, Settings, redefina a senha do banco. Grave `DATABASE_MIGRATION_URL` com a senha nova.
5. **Dono:** faça o merge. A primeira execução do workflow cria o projeto na Vercel e falha na conferência das variáveis. Isso é esperado.
6. **CTO, Vercel:** no projeto `mise`, em Settings, Environment Variables, ambiente Production, crie `APP_URL`, `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY`. `APP_URL` é o domínio de produção que aparece em Settings, Domains. Confira em Settings, Git que nenhum repositório está ligado e em Settings, Functions que a região é `gru1`.
7. **Dono, Vercel:** escolha a senha do `app_runtime` e crie `DATABASE_URL` com ela, marcada como Sensitive.
8. **CTO, GitHub:** em Actions, Deploy, use "Run workflow" na `main`. As migrações rodam, o site é publicado, e a verificação de saúde falha, porque o `app_runtime` ainda não tem login. Também é esperado.
9. **Dono, Supabase:** no SQL Editor, rode uma vez o comando abaixo, com a mesma senha do passo 7. Depois, apague a consulta do histórico e das consultas salvas.

   ```sql
   ALTER ROLE app_runtime LOGIN PASSWORD '<senha do app_runtime>';
   ```

10. **CTO, GitHub:** "Run workflow" de novo. Agora o job termina verde.
11. **Supabase:** repita os ajustes de "Recuperação de senha", mais abaixo.

### Conta de exemplo

Só dados de exemplo. Nenhuma conta de vendedora real é criada antes da MISE-014.

1. **Dono, Supabase:** em Authentication, Users, "Add user", "Create new user", com um e-mail `@example.com` e "Auto Confirm User" marcado. Guarde a senha no Vault do OpenBot.
2. **Dono, Supabase:** copie o id do usuário e rode no SQL Editor:

   ```sql
   WITH new_store AS (
     INSERT INTO app.store (name) VALUES ('Loja de exemplo') RETURNING id
   )
   INSERT INTO app.store_member (user_id, store_id)
   SELECT '<id do usuário>'::uuid, id FROM new_store;
   ```

### Ligar a demonstração

Na hora da demonstração, e só numa loja sem dado real de clientes: o "Recomeçar demo" apaga tudo dela.

1. **Dono, Supabase:** no SQL Editor, primeiro só confira a loja do usuário. O resultado precisa ter exatamente uma linha, com o nome da loja de exemplo. Se não tiver, pare:

   ```sql
   SELECT id, name FROM app.store
   WHERE id = (SELECT store_id FROM app.store_member WHERE user_id = '<id do usuário>'::uuid);
   ```

   Depois, com o mesmo usuário, marque a loja. O resultado precisa ser a mesma linha:

   ```sql
   UPDATE app.store SET is_demo = true
   WHERE id = (SELECT store_id FROM app.store_member WHERE user_id = '<id do usuário>'::uuid)
   RETURNING id, name;
   ```

2. **Dono, Vercel:** crie `DEMO_MODE` com o valor `true` em Production e publique de novo.

Para desligar, rode o mesmo comando com `is_demo = false` e apague `DEMO_MODE`.

## Limpeza das conversas da demo

O banco apaga de hora em hora, com o `pg_cron`, as mensagens com mais de 24 horas das lojas com `is_demo = true`, e as conversas e os clientes que sobram vazios. Nas outras lojas, nada é apagado. A migração liga a extensão e cria o job sozinha: não há passo manual.

Logo depois da publicação que trouxe a limpeza, faça as três primeiras conferências no SQL Editor do Supabase. Nenhuma delas muda dados.

- Conferir o job, que deve aparecer uma vez, com `0 * * * *` e `active` igual a `true`. Se não aparecer, ou se `cron.job` não existir, a limpeza não está agendada: avise o CTO.

  ```sql
  SELECT jobname, schedule, active FROM cron.job;
  ```

- Conferir que a aplicação não alcança o job nem a função. O resultado deve ser `false` e `false`:

  ```sql
  SELECT has_schema_privilege('app_runtime', 'cron', 'USAGE'),
         has_function_privilege('app_runtime', 'app.forget_old_demo_talk()', 'EXECUTE');
  ```

- Conferir que a limpeza apaga de verdade. Depois da primeira hora cheia, o resultado deve ser `0`:

  ```sql
  SELECT count(*) FROM app.message m JOIN app.store s ON s.id = m.store_id
  WHERE s.is_demo AND m.created_at < now() - interval '26 hours';
  ```

- Ver as últimas execuções. `succeeded` só diz que o job rodou, não que apagou algo:

  ```sql
  SELECT status, return_message, start_time FROM cron.job_run_details ORDER BY start_time DESC LIMIT 5;
  ```

- Pausar. Para religar, use `active := true`:

  ```sql
  SELECT cron.alter_job(jobid, active := false) FROM cron.job WHERE jobname = 'forget-old-demo-talk';
  ```

A mesma limpeza roda quando alguém escreve como cliente na apresentação. A conversa em que a pessoa escreve continua, só sem as mensagens antigas. Com o job pausado, só essa limpeza acontece.

## Limites do cadastro

O banco recusa preço, nome e número de sessões fora dos limites em tudo o que for gravado. As linhas anteriores à regra não são conferidas. Uma linha antiga fora do limite continua lá, mas só aceita mudança que também corrija o valor.

A conferência é opcional, no SQL Editor do Supabase:

1. Veja se há linhas antigas fora do limite. Esta consulta só lê, e o esperado é `0` nas três colunas:

   ```sql
   SELECT
     (SELECT count(*) FROM app.procedure WHERE price_cents NOT BETWEEN 100 AND 9999999 OR char_length(name) NOT BETWEEN 1 AND 60) AS procedimentos,
     (SELECT count(*) FROM app.professional WHERE char_length(name) NOT BETWEEN 1 AND 60) AS profissionais,
     (SELECT count(*) FROM app.package WHERE price_cents NOT BETWEEN 100 AND 9999999 OR sessions_total NOT BETWEEN 2 AND 50 OR char_length(name) NOT BETWEEN 1 AND 60) AS pacotes;
   ```

2. Se der `0` nas três, valide. Nenhum dado muda. Se der outro número, corrija antes essas linhas no painel:

   ```sql
   ALTER TABLE app.professional VALIDATE CONSTRAINT professional_name_length;
   ALTER TABLE app.procedure VALIDATE CONSTRAINT procedure_name_length;
   ALTER TABLE app.procedure VALIDATE CONSTRAINT procedure_price_cents_range;
   ALTER TABLE app.package VALIDATE CONSTRAINT package_name_length;
   ALTER TABLE app.package VALIDATE CONSTRAINT package_sessions_total_range;
   ALTER TABLE app.package VALIDATE CONSTRAINT package_price_cents_range;
   ```

## Publicar de novo

- Todo merge na `main` publica sozinho.
- Para repetir a publicação da `main`, por exemplo depois de mudar uma variável na Vercel, use "Run workflow" em Actions, Deploy. Ela só roda se o CI passou nesse commit.
- Mudança de variável na Vercel só vale numa publicação nova.

## Voltar versão

1. Na Vercel, em Deployments, abra a publicação anterior e use "Instant Rollback". Pela linha de comando: `vercel rollback <endereço da publicação>`.
2. Depois de voltar, as publicações novas não assumem o domínio sozinhas. Quando a correção entrar na `main`, use "Undo Rollback" no painel, ou promova a publicação nova.
3. A volta não desfaz migrações. Por isso toda migração precisa funcionar com a versão anterior do código, e a remoção de uma coluna é feita em duas entregas.
4. Exceção: não volte para uma publicação anterior à MISE-017. A migração dela apagou tabelas e colunas que as telas antigas usam, e só o login e a página inicial funcionariam. Corrija com uma publicação nova.

## Trocar segredos

- **Token da Vercel:** crie um token novo, troque `VERCEL_TOKEN` no Environment `production` e revogue o antigo.
- **Senha do `postgres`:** redefina no Supabase e troque `DATABASE_MIGRATION_URL`.
- **Senha do `app_runtime`:** rode o `ALTER ROLE` acima com a senha nova, troque `DATABASE_URL` na Vercel e use "Run workflow". Entre o `ALTER ROLE` e a publicação nova, o site fica indisponível. Apague a consulta depois.

## Supabase gratuito pausado

O Supabase gratuito pausa o projeto depois de 7 dias sem uso. O site responde que está indisponível e `/api/health` responde 503. Para voltar, abra o projeto no painel do Supabase e use "Restore project". Não é preciso publicar de novo.

## Saúde do site

`GET /api/health` confere a configuração e faz uma consulta como `app_runtime`. Responde `200 {"status":"ok"}` ou `503 {"status":"unavailable"}`, sem detalhe, e nunca vai para cache. O log registra só o código do erro, em `Health check failed: <código>`.

## Endereço do site

`APP_URL` é o endereço público exato do site, com `https` e sem barra no final. O login recusa envios de qualquer outra origem. Se o domínio mudar, mude a variável junto.

## Chave que assina as sessões

A aplicação confere a assinatura de cada sessão com as chaves públicas do Supabase e só aceita o algoritmo `ES256`. O projeto do Supabase precisa usar uma chave desse tipo antes da primeira publicação. Mudar de algoritmo exige mudar o código.

A lista de chaves fica em memória e é atualizada a cada 10 minutos. Para trocar a chave sem desconectar ninguém:

1. No Supabase, crie a chave nova, `ES256`, como chave em espera.
2. Aguarde mais de 10 minutos, para a lista da aplicação já conter a nova.
3. Ative a chave nova.
4. Só revogue a antiga depois que as sessões assinadas por ela forem renovadas, ou seja, depois do prazo de validade do token.

Se as chaves ficarem fora do ar, a lista anterior vale por até 1 hora. Sem lista, o painel manda ao login e o login responde que está indisponível. A sessão continua no navegador e volta quando as chaves voltarem.

## Recuperação de senha

O `supabase/config.toml` vale só para o ambiente local. No painel do projeto publicado, repita:

| Ajuste                                                | Valor                                                    |
| ----------------------------------------------------- | -------------------------------------------------------- |
| URL do site                                           | O mesmo valor de `APP_URL`                               |
| Modelo do e-mail de recuperação                       | Assunto e conteúdo de `supabase/templates/recovery.html` |
| Validade dos links de e-mail                          | 1800 segundos (30 minutos)                               |
| Intervalo mínimo entre e-mails para a mesma conta     | 300 segundos (5 minutos)                                 |
| Tamanho mínimo da senha                               | 12 caracteres                                            |
| Pedir a senha atual ou nova entrada para trocar senha | Desligado                                                |

- O link do e-mail usa a URL do site, nunca o endereço do pedido. Ela não pode terminar com barra.
- O assunto do e-mail é "Crie uma nova senha no Mise".
- A validade é um ajuste único do Supabase: ela vale também para os outros links de e-mail, como o convite.
- O envio real de e-mails ainda não está configurado.
- Nos logs, `password_reset_sessions_not_ended` significa que alguém usou o link de nova senha e o encerramento dos acessos da conta falhou duas vezes. Eles podem continuar abertos até uma nova troca. A senha pode ter mudado ou não: com `Password change not confirmed` por perto, a troca não foi confirmada.

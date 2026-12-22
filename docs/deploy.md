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

| Onde                               | Nome                       | Tipo               | Valor                                                                                                         |
| ---------------------------------- | -------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------- |
| GitHub, Environment `production`   | `VERCEL_TOKEN`             | Segredo            | Token da Vercel, só do time do projeto, com validade                                                          |
| GitHub, Environment `production`   | `DATABASE_MIGRATION_URL`   | Segredo            | Endereço "Session pooler" do Supabase (porta 5432), usuário `postgres.<ref>`, com `?schema=app` no final      |
| GitHub, Environment `production`   | `VERCEL_SCOPE`             | Variável           | Identificador (slug) do time da Vercel                                                                        |
| Vercel, projeto `mise`, Production | `APP_URL`                  | Variável           | Endereço público do site, com `https` e sem barra no final. Não marque como Sensitive: o workflow precisa ler |
| Vercel, projeto `mise`, Production | `DATABASE_URL`             | Variável Sensitive | Endereço "Transaction pooler" do Supabase (porta 6543), usuário `app_runtime.<ref>`, com `?schema=app`        |
| Vercel, projeto `mise`, Production | `SUPABASE_URL`             | Variável           | `https://<ref>.supabase.co`                                                                                   |
| Vercel, projeto `mise`, Production | `SUPABASE_PUBLISHABLE_KEY` | Variável           | Chave publicável (`sb_publishable_...`). Nunca a chave secreta                                                |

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

## Publicar de novo

- Todo merge na `main` publica sozinho.
- Para repetir a publicação da `main`, por exemplo depois de mudar uma variável na Vercel, use "Run workflow" em Actions, Deploy. Ela só roda se o CI passou nesse commit.
- Mudança de variável na Vercel só vale numa publicação nova.

## Voltar versão

1. Na Vercel, em Deployments, abra a publicação anterior e use "Instant Rollback". Pela linha de comando: `vercel rollback <endereço da publicação>`.
2. Depois de voltar, as publicações novas não assumem o domínio sozinhas. Quando a correção entrar na `main`, use "Undo Rollback" no painel, ou promova a publicação nova.
3. A volta não desfaz migrações. Por isso toda migração precisa funcionar com a versão anterior do código, e a remoção de uma coluna é feita em duas entregas.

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

## Encerrar as sessões de uma conta

Derruba todos os acessos abertos de uma conta, em todos os aparelhos ao mesmo tempo. A senha não muda.

**Quando usar:**

- A pessoa clicou em "Sair" com o Supabase fora do ar. O navegador perde o acesso, mas a sessão pode continuar aberta no Supabase.
- Aparelho perdido ou roubado.
- Suspeita de acesso indevido.
- Antes de remover uma pessoa da loja.

**Quem executa:** o dono do projeto no Supabase. Ninguém mais tem acesso ao painel.

Se o Supabase ainda estiver fora do ar, espere ele voltar. Antes disso, não dá para fazer nada.

**Passos:**

1. No Supabase, em Authentication, Users, ache a conta pelo e-mail e copie o id. Cole o e-mail e o id só no SQL Editor, em nenhum outro lugar.
2. No SQL Editor, confira o que será apagado:

   ```sql
   SELECT id, created_at, updated_at, user_agent
   FROM auth.sessions
   WHERE user_id = '<id do usuário>'::uuid;
   ```

   Cada linha é um aparelho ou navegador conectado. Nenhuma linha quer dizer que a conta não tem sessão aberta: não há o que apagar.

3. Apague só as sessões dessa conta:

   ```sql
   DELETE FROM auth.sessions
   WHERE user_id = '<id do usuário>'::uuid;
   ```

   Os tokens de renovação dessas sessões são apagados junto. **Nunca rode o `DELETE` sem o `WHERE`: isso desconecta todas as contas.**

4. Rode de novo o `SELECT` do passo 2. Ele deve voltar 0 linhas.
5. Apague a consulta do histórico e das consultas salvas do SQL Editor.
6. Se houver suspeita de senha vazada, troque também a senha da conta: pela tela "Esqueci minha senha" ou, no painel, em Authentication, Users, com "Send password recovery". As duas formas mandam um e-mail com o link de nova senha. Enquanto o envio real de e-mails não estiver configurado (veja "Recuperação de senha"), o e-mail pode não chegar: nesse caso, avise o CTO.

**Como conferir:** no aparelho da pessoa, a próxima página do painel leva ao `/login`. Ela consegue entrar de novo com a senha.

**Limite:** o token já emitido continua com assinatura válida até vencer (no Supabase, o padrão é 1 hora). Mesmo assim, o app recusa esse token, porque cada página e cada action do painel perguntam ao servidor do Supabase se a sessão ainda existe (`getSessionUser`, em `src/server/auth.ts`). O proxy confere só a assinatura e não basta sozinho. Se alguma rota passar a confiar só na assinatura, este procedimento deixa de valer para ela.

# Publicação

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

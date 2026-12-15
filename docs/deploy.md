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

# Esteira de PRs

O time aprova por etiquetas e o CTO faz o merge. O dono só decide o que leva `precisa-dono`.

## Fluxo

1. O Dev abre o PR em rascunho. Se a spec marcar Sec Review OBRIGATÓRIO, coloca `sec-required`.
2. Com o CI verde, o Dev tira o PR do rascunho.
3. O QA testa e coloca `qa-ok`. Com `sec-required`, o Sec revisa e coloca `sec-ok`.
4. O CTO faz a revisão final e coloca `cto-ok`.
5. Com `quality`, `integration`, `audit` e `team-gate` verdes, o CTO faz o merge (squash) e apaga a branch. A publicação é automática (`docs/deploy.md`).

## Etiquetas

| Etiqueta       | Quem coloca | Efeito em `team-gate`    |
| -------------- | ----------- | ------------------------ |
| `qa-ok`        | QA          | Sempre exigida           |
| `cto-ok`       | CTO         | Sempre exigida           |
| `sec-required` | Dev         | Passa a exigir `sec-ok`  |
| `sec-ok`       | Sec         | Aprovação de segurança   |
| `precisa-dono` | Qualquer um | Passa a exigir `dono-ok` |
| `dono-ok`      | Só o dono   | Autorização do dono      |

Para criar ou atualizar as etiquetas, com o GitHub CLI conectado: `bash scripts/create-team-labels.sh`.

## O que leva `precisa-dono`

- Gasto, conta nova, serviço ou plano pago.
- Mudança de escopo ou de prioridade do produto.
- Primeiro uso com dados reais de clientes, e qualquer mudança que trate dados reais.
- Migração destrutiva com dados reais no banco.
- Segredos de produção, permissões e ajustes do GitHub, da Vercel e do Supabase.
- Mudança neste portão: `team-gate.yml`, regras da `main` ou este documento.
- Achado de segurança alto ou crítico sem correção, ou divergência entre Sec e CTO.

## Código novo no PR

Um push novo, ou reabrir o PR, deixa `team-gate` vermelho e retira `qa-ok`, `sec-ok` e `cto-ok`. Espere o job `remove-old-approvals` terminar e aprove de novo. `dono-ok` fica, porque autoriza o assunto, não a versão do código.

## Dependabot

- Todo PR do Dependabot exige `sec-ok`, mesmo sem `sec-required`, além de `qa-ok` e `cto-ok`.
- Versões patch e minor entram por essa revisão. Major segue o fluxo normal.
- **Atualização do PR:** o GitHub pode dar ao Dependabot um token só de leitura. Nesse caso, `remove-old-approvals` falha e as etiquetas antigas ficam. Depois, qualquer etiqueta nova deixaria `team-gate` verde com aprovações do código anterior. Se esse job falhar, retire à mão `qa-ok`, `sec-ok` e `cto-ok`.

PR de fork também não consegue retirar etiquetas, mas nunca passa em `team-gate`.

## Antes do merge

O CTO confere, em todo PR, se `qa-ok`, `cto-ok` e, quando exigida, `sec-ok` ainda estão lá e se foram colocadas depois do último commit.

## Limites do portão

- As etiquetas são um combinado, não um bloqueio técnico: quem escreve no repositório consegue colocar qualquer uma.
- `team-gate` só impede o merge se as regras da `main` o exigirem. Em repositório privado, o plano gratuito do GitHub não aplica essas regras. Nesse caso, o CTO confere os checks antes do merge.
- O GitHub usa a versão do workflow que está no próprio PR. Um PR que altera `team-gate.yml` altera também a verificação dele, por isso leva `precisa-dono`.
- Uma etiqueta colocada logo depois de um push, antes de as antigas saírem, pode deixar `team-gate` verde com aprovações velhas. Por isso existe a conferência em "Antes do merge".

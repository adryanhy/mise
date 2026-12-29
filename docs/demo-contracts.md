# Contratos das ações do painel

Todas ficam em `src/app/(panel)/demo-actions.ts`. As telas não acessam o banco nem as funções de `src/server`.

## Regras gerais

- Toda ação confere o login. Sem ele, leva para `/login`. O usuário e a loja vêm da sessão, nunca do navegador.
- Conta sem loja: a ação falha com `StoreAccessError`. A tela já trata isso com `getCurrentStore`.
- Um id de outra loja responde `NOT_FOUND`, igual a um id que não existe.
- As entradas são conferidas no servidor, com zod. Um erro esperado volta como `{ ok: false, error }`, sem exceção.
- Todo instante (`startsAt`, `createdAt`, `lastMessageAt`...) é texto ISO em UTC. Datas (`date`) são `AAAA-MM-DD` e horas (`time`) são `HH:MM`, em São Paulo.
- O Next.js executa as ações de uma página uma de cada vez. Por isso a cliente da simulação usa uma rota, e não uma ação: a IA leva até 20 s para responder, e o painel continua a atualizar.

## Só na demonstração

`resetDemo` e a rota da simulação exigem `DEMO_MODE="true"` e uma loja marcada com `is_demo`. Sem um dos dois, respondem `DISABLED`. O Modo apresentação segue a mesma regra. As outras valem para qualquer loja.

## Cliente (simulação)

A rota é `/api/demo/conversa`. Ela usa o login da sessão e responde JSON, nunca guardado em cache. O `POST` só aceita a origem do próprio endereço.

| Pedido                          | Resposta (200)                          | Erros                                                                |
| ------------------------------- | --------------------------------------- | -------------------------------------------------------------------- |
| `POST { conversationId, text }` | `{ ok, conversationId }`                | `INVALID` 400, `NOT_FOUND` e `DISABLED` 404, `BUSY` 409, `LIMIT` 429 |
| `GET ?conversa=<id>`            | `{ ok, view: { messages, agentBusy } }` | `NOT_FOUND` e `DISABLED` 404                                         |

- Sem login: 401. O `POST` responde quando o atendente termina; a resposta dele chega pelo `GET`.
- `text`: 1 a 500 caracteres, sem contar espaços nas pontas.
- Com `null`, cria a cliente ("Cliente da demo", "Cliente da demo 2"...) com telefone fictício e a conversa. São até 30 clientes até o próximo "Recomeçar demo"; depois, `LIMIT`.
- `BUSY`: o atendente ainda responde a mensagem anterior. `LIMIT`: mais de 10 mensagens por minuto ou 100 por dia da mesma cliente.
- `view.messages`: `{ id, from: "client" | "business", body, createdAt }`. As mensagens da recepção aparecem como do estúdio, sem nome. Os eventos do painel não aparecem.

## Conversas

| Ação                                    | Resposta                                | Erros                                 |
| --------------------------------------- | --------------------------------------- | ------------------------------------- |
| `listConversations()`                   | lista de `ConversationSummary`, até 100 |                                       |
| `countWaiting()`                        | quantas esperam a recepção              |                                       |
| `getConversation(conversationId)`       | `{ ok, conversation }`                  | `NOT_FOUND`                           |
| `takeOver(conversationId)`              | `{ ok }`                                | `NOT_FOUND`                           |
| `sendAsReception(conversationId, text)` | `{ ok }`                                | `INVALID`, `NOT_FOUND`, `NOT_ALLOWED` |
| `handBack(conversationId)`              | `{ ok }`                                | `NOT_FOUND`, `NOT_ALLOWED`            |
| `undoHandBack(conversationId)`          | `{ ok }`                                | `NOT_FOUND`, `NOT_ALLOWED`            |

- `ConversationSummary`: `{ id, clientName, state, handoffReason, lastMessage: { author, body } | null, lastMessageAt, agentBusy }`. `state` é `agent`, `needs_reception` ou `with_reception`. As que precisam da recepção vêm primeiro; depois, as mais novas. `lastMessage.body` tem até 120 caracteres. Enquanto a conversa espera a recepção, `lastMessage` é a última da cliente.
- `conversation`: o mesmo, sem `lastMessage`, mais `nextAppointment` (`{ procedure, date, time, status }` ou `null`) e `messages`, as últimas 200: `{ id, author, authorName, body, createdAt, isFromPriceTable }`. `isFromPriceTable`: o atendente escreveu preços, e todos estão na tabela de agora. `author` é `client`, `agent`, `reception` ou `system`.
- `takeOver` vale em qualquer momento. Uma resposta que a IA ainda escrevia não é gravada.
- `sendAsReception`: 1 a 1000 caracteres, só depois de assumir. O nome de quem assina vem do perfil do login (`user_metadata.name`, até 80 caracteres). Sem nome, fica "Recepção". O e-mail nunca é usado.
- `handBack` só vale depois de assumir. `undoHandBack` vale por 10 segundos.
- Repetir `takeOver` ou `handBack` não muda nada e responde `ok`.

## Agenda

| Ação                              | Resposta                                  | Erros                                                                    |
| --------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------ |
| `getDayAgenda(date)`              | `{ ok, date, openDays, appointments }`    | `INVALID`                                                                |
| `getNewBooking()`                 | `{ id, date, time }` ou `null`            |                                                                          |
| `searchClients(query)`            | `{ ok, clients: { id, name, phone }[] }`  | `INVALID`                                                                |
| `findFreeSlots(query)`            | `{ ok, slots }`                           | `INVALID`                                                                |
| `bookByReception(input)`          | `{ ok, appointmentId, startsAt, endsAt }` | `INVALID`, `NOT_FOUND` e os de `book` (`SLOT_TAKEN`, `NOT_QUALIFIED`...) |
| `undoBooking(appointmentId)`      | `{ ok }`                                  | `NOT_FOUND`, `NOT_ALLOWED`                                               |
| `markMissed(appointmentId)`       | `{ ok }`                                  | `NOT_FOUND`, `NOT_ALLOWED`                                               |
| `sendConfirmation(appointmentId)` | `{ ok }`                                  | `NOT_FOUND`, `NOT_PENDING`                                               |
| `sendReminder(appointmentId)`     | `{ ok }`                                  | `NOT_FOUND`, `NOT_PENDING`                                               |

- `openDays`: os próximos 7 dias em que a clínica abre, a partir de hoje.
- `appointments`: `{ id, startsAt, endsAt, time, clientName, procedure, professional, status, packageLabel, reminderSentAt, source, isNew, conversationId, handoffReason }`, de todos os status, por horário. `packageLabel` já vem com a palavra do segmento ("sessão 4 de 10"). `source`: `"agent"` quando o atendente de IA agendou e `"reception"` nos outros casos, também nos horários que vêm com o exemplo, menos o da Larissa, que o atendente agendou na conversa dela. `isNew`: agendado pelo atendente há menos de 30 segundos. `handoffReason` só vem enquanto a conversa espera a recepção.
- `searchClients`: parte do nome ou do telefone, até 80 caracteres. Devolve até 10. Vazio devolve as primeiras.
- `findFreeSlots`: `{ procedureId, professionalId?, date }`.
- `getNewBooking`: o último horário que o atendente agendou há menos de 30 segundos, para o aviso do Modo apresentação.
- `bookByReception`: `{ client, procedureId, professionalId, startsAt }`. `client` é `{ id }` ou `{ name, phone }`. Uma cliente nova só é gravada junto com o agendamento. O horário precisa ser um dos que `findFreeSlots` devolve.
- `undoBooking` apaga o registro. Só vale para agendamento da recepção, pendente, com menos de 10 segundos e sem lembrete enviado. A cliente nova, salva junto com ele, também é apagada, se não tiver outro atendimento nem conversa.
- `markMissed` só vale depois do horário do atendimento. `sendReminder`, só antes, e só uma vez.
- `sendConfirmation` é para logo depois de `bookByReception`: igual a `sendReminder`, só com outro texto. Quem chegar primeiro envia, e a outra não escreve de novo. A resposta "sim" confirma nos dois casos. Como a mensagem acaba com o direito de desfazer, a tela espera esse prazo antes de chamar.

## Clínica

| Ação                                            | Resposta                                                 | Erros                                                                    |
| ----------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------ |
| `getClinicInfo()`                               | `{ clinic, hours, procedures, professionals, packages }` |                                                                          |
| `getEditableCatalog()`                          | `{ procedures, professionals, pairs, packages }`         |                                                                          |
| `createProcedure(input)`                        | `{ ok, id }`                                             | `INVALID` (com `fields`), `LIMIT` (com `max`)                            |
| `updateProcedure(procedureId, input)`           | `{ ok }`                                                 | `INVALID` (com `fields`), `NOT_FOUND`                                    |
| `setProcedureActive(procedureId, active)`       | `{ ok }`                                                 | `NOT_FOUND`, `INVALID` ao reativar com nome repetido                     |
| `deleteProcedure(procedureId)`                  | `{ ok }`                                                 | `NOT_FOUND`, `HAS_APPOINTMENTS`                                          |
| `createProfessional(input)`                     | `{ ok, id }`                                             | `INVALID` (com `fields`), `LIMIT` (com `max`)                            |
| `updateProfessional(professionalId, input)`     | `{ ok }`                                                 | `INVALID` (com `fields`), `NOT_FOUND`                                    |
| `setProfessionalActive(professionalId, active)` | `{ ok }`                                                 | `NOT_FOUND`, `INVALID` ao reativar sem procedimento ou com nome repetido |
| `deleteProfessional(professionalId)`            | `{ ok }`                                                 | `NOT_FOUND`, `HAS_APPOINTMENTS`                                          |
| `createPackage(input)`                          | `{ ok, id }`                                             | `INVALID` (com `fields`), `LIMIT` (com `max`)                            |
| `updatePackage(packageId, input)`               | `{ ok }`                                                 | `INVALID` (com `fields`), `NOT_FOUND`                                    |
| `deletePackage(packageId)`                      | `{ ok }`                                                 | `NOT_FOUND`                                                              |
| `updateAddress(input)`                          | `{ ok }`                                                 | `INVALID` (com `fields`)                                                 |
| `updateHours(input)`                            | `{ ok, scheduleUpdatedAt }`                              | em `reason`: `INVALID` (com `issues`), `CONFLICT`                        |

- `getClinicInfo` traz só o que está ativo. `getEditableCatalog` é para as telas de cadastro: traz também os desativados, quem faz o quê (`pairs`) e, em cada item, `hasAppointments` e `futureAppointments`.
- Procedimento: `{ name, durationMin, price, professionalIds }`. Desativar mantém os agendamentos marcados. Apagar leva os pacotes junto e só vale sem nenhum agendamento, passado ou futuro.
- Profissional: `{ name, roleLabel, procedureIds }`. `roleLabel` pode ser vazio. Quem está ativo precisa de pelo menos 1 procedimento. As outras regras são as do procedimento.
- Pacote: `{ name, procedureId, sessionsTotal, price }`, com 2 a 50 sessões. Só vale um procedimento ativo. Ninguém agenda um pacote: apagar sempre pode, e não existe desativar.
- Cada loja tem no máximo 100 procedimentos, 50 profissionais e 100 pacotes, contando os desativados. Acima disso, `LIMIT`.
- Nome: até 60 caracteres. Não repete o de outro item ativo do mesmo tipo na loja, sem diferenciar maiúsculas de minúsculas. Vale ao criar, mudar e reativar.
- O banco também recusa nome, preço e número de sessões fora dos limites. O teto de itens e o nome repetido são conferidos só no servidor.
- `price` é o texto digitado: "150", "150,00" ou "R$ 1.350,00". De R$ 1,00 a R$ 99.999,99. O atendente já usa o preço novo na próxima resposta.
- `updateHours` recebe `{ weekdays, scheduleUpdatedAt }`, os 7 dias a partir de domingo. `CONFLICT`: outra aba salvou antes.
- Endereço: `{ addressLine, addressDistrict, addressReference }`. Só a rua é obrigatória. O atendente já usa o novo na próxima resposta.
- O telefone e as regras do atendente não têm tela para mudar.
- Depois de salvar, `/clinica?salvo=horarios`, `/clinica?salvo=endereco` e `/clinica/procedimentos?salvo=<id>` destacam a linha por 2 segundos.

## Recomeçar

`resetDemo()` responde `{ ok }`, ou `DISABLED` ou `FAILED`. Apaga e recria os dados da loja.

## Dados pessoais na demonstração

- As mensagens somem no próximo "Recomeçar demo" ou 24 horas depois, na limpeza que roda de hora em hora.
- Clientes sem atendimento nem conversa também somem 24 horas depois do cadastro, na mesma limpeza. Com atendimento, nome e telefone ficam até o próximo "Recomeçar demo". Use só dados fictícios.
- Nada das conversas vai para o log. A IA recebe só as últimas 20 mensagens, sem o nome e o telefone do cadastro.

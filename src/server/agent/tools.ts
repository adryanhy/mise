import "server-only";
import { z } from "zod";
import type { HandoffReason } from "@/generated/prisma/client";
import {
  addDays,
  businessInstant,
  businessNow,
  isBusinessDate,
  isBusinessTime,
} from "@/lib/business-date";
import { formatCents } from "@/lib/money";
import {
  getClinic,
  listPackages,
  listProcedures,
  listProfessionals,
} from "@/server/clinic/catalog";
import { book, type BookError } from "@/server/schedule/book";
import { getScheduleSettings } from "@/server/schedule/settings";
import {
  freeSlots,
  nextDaysWithSlots,
  type DayWithSlots,
} from "@/server/schedule/slots";
import type { ToolDefinition } from "./client";
import { wasOffered, type LastExchange } from "./confirmation";
import { dayLabel, WEEKDAYS } from "./dates";

/** The scope of the tools. The server fixes it, and the model never sees it. */
export type ToolContext = {
  userId: string;
  /** The client of the conversation, the only one who gets a booking. */
  clientId: string;
  exchange: LastExchange;
  now: Date;
};

export type ToolOutcome = {
  ok: boolean;
  /** For the model. */
  content: string;
  /** What was booked, to tell the client. */
  booked?: string;
  handoff?: HandoffReason;
};

const BOOKING_DAYS = 90;
const DAYS_SHOWN = 3;

const done = (data: unknown): ToolOutcome => ({
  ok: true,
  content: JSON.stringify(data),
});
const refuse = (erro: string): ToolOutcome => ({
  ok: false,
  content: JSON.stringify({ erro }),
});

const price = (cents: number) => `R$ ${formatCents(cents)}`;

const optional = <T extends z.ZodType>(schema: T) => schema.nullish();
const nothing = z.object({});
const slotsInput = z.object({
  procedimento_id: z.uuid(),
  data: optional(z.string().refine(isBusinessDate)),
  profissional_id: optional(z.uuid()),
});
const bookInput = z.object({
  procedimento_id: z.uuid(),
  profissional_id: z.uuid(),
  inicio: z
    .string()
    .transform((value) => value.split("T"))
    .pipe(
      z.tuple([
        z.string().refine(isBusinessDate),
        z.string().refine(isBusinessTime),
      ]),
    ),
});
const HANDOFF_REASONS = [
  "health",
  "reschedule",
  "cancel",
  "unknown",
  "human",
] as const satisfies HandoffReason[];
const handoffInput = z.object({ motivo: z.enum(HANDOFF_REASONS) });

const BOOK_ERRORS: Record<BookError, string> = {
  PAST: "Esse horário já passou.",
  CLOSED: "Não há atendimento nesse dia.",
  OUTSIDE_HOURS: "Esse horário não existe na agenda.",
  SLOT_TAKEN: "Esse horário acabou de ser ocupado. Ofereça outro.",
  NOT_QUALIFIED: "Esse profissional não faz esse procedimento.",
};

const isTooFar = (date: string, now: Date) =>
  date > addDays(businessNow(now).date, BOOKING_DAYS);

async function clinicInfo({ userId }: ToolContext) {
  const [clinic, { weekdays }] = await Promise.all([
    getClinic(userId),
    getScheduleSettings(userId),
  ]);
  return done({
    nome: clinic.name,
    endereco: clinic.addressLine,
    bairro: clinic.addressDistrict,
    referencia: clinic.addressReference,
    telefone: clinic.phone,
    horarios: weekdays.map(({ weekday, opensAt, closesAt }) => ({
      dia: WEEKDAYS[weekday],
      horario: opensAt && closesAt ? `${opensAt} às ${closesAt}` : "fechado",
    })),
    observacao: "Fechado em feriado nacional.",
  });
}

async function procedures({ userId }: ToolContext) {
  const [all, packages, professionals] = await Promise.all([
    listProcedures(userId),
    listPackages(userId),
    listProfessionals(userId),
  ]);
  return done(
    all.map((procedure) => ({
      procedimento_id: procedure.id,
      nome: procedure.name,
      duracao_min: procedure.durationMin,
      preco: price(procedure.priceCents),
      profissionais: professionals
        .filter(({ id }) => procedure.professionalIds.includes(id))
        .map(({ id, name, roleLabel }) => ({
          profissional_id: id,
          nome: name,
          funcao: roleLabel,
        })),
      pacotes: packages
        .filter(({ procedureId }) => procedureId === procedure.id)
        .map(({ name, sessionsTotal, priceCents }) => ({
          nome: name,
          sessoes: sessionsTotal,
          preco: price(priceCents),
        })),
    })),
  );
}

/** One entry for each day and professional, which is short for the model. */
function describeDays(days: DayWithSlots[]) {
  return days.map(({ date, slots }) => ({
    data: date,
    dia: dayLabel(date),
    profissionais: [
      ...Map.groupBy(slots, ({ professionalId }) => professionalId),
    ].map(([id, own]) => ({
      profissional_id: id,
      nome: own[0]!.professionalName,
      horarios: own.map(({ startsAt }) => businessNow(new Date(startsAt)).time),
    })),
  }));
}

async function availableSlots(
  { userId, now }: ToolContext,
  input: z.infer<typeof slotsInput>,
) {
  const procedureId = input.procedimento_id;
  const professionalId = input.profissional_id ?? undefined;
  const query = { procedureId, professionalId };
  const { date: today } = businessNow(now);
  const date = input.data;

  const procedure = (await listProcedures(userId)).find(
    ({ id }) => id === procedureId,
  );
  if (!procedure) return refuse("Esse procedimento não existe.");
  if (professionalId && !procedure.professionalIds.includes(professionalId)) {
    return refuse(BOOK_ERRORS.NOT_QUALIFIED);
  }
  if (date && date < today) return refuse("Essa data já passou.");
  if (date && isTooFar(date, now)) {
    return refuse(`A agenda abre só até ${BOOKING_DAYS} dias.`);
  }

  if (date) {
    const slots = await freeSlots(userId, { ...query, date }, now);
    if (slots.length) return done({ dias: describeDays([{ date, slots }]) });
  }
  const next = await nextDaysWithSlots(
    userId,
    { ...query, fromDate: date ?? today },
    now,
  );
  return done({
    ...(date && { aviso: `Sem horário livre em ${dayLabel(date)}.` }),
    dias: describeDays(next.slice(0, DAYS_SHOWN)),
  });
}

async function bookSlot(
  { userId, clientId, exchange, now }: ToolContext,
  input: z.infer<typeof bookInput>,
) {
  const [date, time] = input.inicio;
  const [all, professionals] = await Promise.all([
    listProcedures(userId),
    listProfessionals(userId),
  ]);
  const procedure = all.find(({ id }) => id === input.procedimento_id);
  if (!procedure) return refuse("Esse procedimento não existe.");
  const able = professionals.filter(({ id }) =>
    procedure.professionalIds.includes(id),
  );
  const professional = able.find(({ id }) => id === input.profissional_id);
  if (!professional) return refuse(BOOK_ERRORS.NOT_QUALIFIED);
  if (isTooFar(date, now)) return refuse(BOOK_ERRORS.OUTSIDE_HOURS);

  const summary = `${procedure.name}, ${dayLabel(date)}, às ${time}, com ${professional.name}`;
  const offered = wasOffered(exchange, {
    procedure: procedure.name,
    professional: professional.name,
    otherProfessionals: able
      .filter(({ id }) => id !== professional.id)
      .map(({ name }) => name),
    date,
    time,
  });
  if (!offered) {
    return refuse(
      `Nada foi agendado: falta a confirmação. Se o horário estiver livre, pergunte exatamente: "Posso agendar ${summary}?" e espere a resposta.`,
    );
  }

  const result = await book(
    userId,
    {
      clientId,
      procedureId: procedure.id,
      professionalId: professional.id,
      startsAt: businessInstant(date, time).toISOString(),
      source: "agent",
    },
    now,
  );
  if (!result.ok) return refuse(BOOK_ERRORS[result.error]);
  return { ...done({ agendado: summary }), booked: summary };
}

type Tool = {
  definition: ToolDefinition;
  run: (context: ToolContext, input: unknown) => Promise<ToolOutcome>;
};

function tool<T extends z.ZodType>(
  name: string,
  description: string,
  properties: Record<string, unknown>,
  schema: T,
  run: (context: ToolContext, input: z.infer<T>) => Promise<ToolOutcome>,
): Tool {
  return {
    definition: {
      name,
      description,
      strict: true,
      input_schema: {
        type: "object",
        properties,
        required: Object.keys(properties),
        additionalProperties: false,
      },
    },
    run: async (context, input) => {
      const parsed = schema.safeParse(input);
      return parsed.success
        ? run(context, parsed.data)
        : refuse("Dados inválidos. Use os ids e os formatos das ferramentas.");
    },
  };
}

const TOOLS: Tool[] = [
  tool(
    "info_clinica",
    "Endereço, telefone e horário de funcionamento por dia da semana.",
    {},
    nothing,
    clinicInfo,
  ),
  tool(
    "procedimentos",
    "Lista completa do que é oferecido: nome, duração, preço, pacotes e quem faz. Use para qualquer pergunta de preço, duração ou pacote. O que não está na lista não é oferecido.",
    {},
    nothing,
    procedures,
  ),
  tool(
    "horarios_livres",
    "Horários livres de um procedimento. Com data, os desse dia, ou os próximos dias se ele não tiver horário. Sem data, os próximos dias com horário.",
    {
      procedimento_id: { type: "string" },
      data: { type: ["string", "null"], description: "AAAA-MM-DD" },
      profissional_id: {
        type: ["string", "null"],
        description: "Só se a pessoa escolheu o profissional",
      },
    },
    slotsInput,
    availableSlots,
  ),
  tool(
    "agendar",
    "Agenda para a pessoa desta conversa. Use só depois que ela aceitar a sua última mensagem, com um único procedimento, dia, horário e profissional.",
    {
      procedimento_id: { type: "string" },
      profissional_id: { type: "string" },
      inicio: { type: "string", description: "AAAA-MM-DDTHH:MM" },
    },
    bookInput,
    bookSlot,
  ),
  tool(
    "passar_recepcao",
    "Passa a conversa para uma pessoa da recepção, que responde no seu lugar. health: saúde, gravidez, remédio, reação, contraindicação ou indicação. reschedule: remarcar. cancel: cancelar. human: pediu uma pessoa. unknown: as ferramentas não têm a resposta.",
    { motivo: { type: "string", enum: HANDOFF_REASONS } },
    handoffInput,
    async (_, { motivo }) => ({ ...done({}), handoff: motivo }),
  ),
];

export const TOOL_DEFINITIONS = TOOLS.map(({ definition }) => definition);

const byName = new Map(TOOLS.map((item) => [item.definition.name, item]));

/** The name of a known tool, or a fixed word: the model can write any name. */
export const toolName = (name: string) => (byName.has(name) ? name : "unknown");

/** `input` comes from the model, so nothing in it is trusted. */
export async function runTool(
  context: ToolContext,
  name: string,
  input: unknown,
): Promise<ToolOutcome> {
  const known = byName.get(name);
  return known
    ? known.run(context, input)
    : refuse("Essa ferramenta não existe.");
}

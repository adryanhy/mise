import "server-only";
import type {
  AppointmentSource,
  AppointmentStatus,
  ConversationState,
  HandoffReason,
  MessageAuthor,
} from "@/generated/prisma/client";
import { addDays, businessInstant, businessNow } from "@/lib/business-date";
import { dayOf } from "@/server/schedule/availability";

// Every name, phone, address and price here is fictitious.

const MINUTE = 60_000;

export const CLINIC = {
  name: "Estúdio Exemplo",
  addressLine: "Rua Exemplo, 123",
  addressDistrict: "Centro",
  addressReference: null,
  phone: "(11) 90000-0000",
};

const CLOSED = { opensAt: null, closesAt: null };
const WEEKDAY = { opensAt: "09:00", closesAt: "19:00" };
/** From Sunday. */
export const WEEK = [
  CLOSED,
  WEEKDAY,
  WEEKDAY,
  WEEKDAY,
  WEEKDAY,
  WEEKDAY,
  { opensAt: "09:00", closesAt: "13:00" },
];
const SCHEDULE = new Map(WEEK.entries());

const CAMILA = "Dra. Camila";
const JULIANA = "Juliana";
export const PROFESSIONALS = [
  { name: CAMILA, roleLabel: "Biomédica esteta" },
  { name: JULIANA, roleLabel: "Esteticista" },
];

export const PROCEDURES = [
  procedure("Limpeza de pele", 60, 180, [JULIANA, CAMILA]),
  procedure("Drenagem", 50, 150, [JULIANA]),
  procedure("Peeling químico", 40, 220, [CAMILA]),
  procedure("Laser", 30, 120, [JULIANA]),
  procedure("Toxina botulínica", 30, 900, [CAMILA]),
  procedure("Microagulhamento", 60, 350, [CAMILA]),
  procedure("Massagem modeladora", 50, 160, [JULIANA]),
  procedure("Radiofrequência facial", 40, 200, [JULIANA]),
];

function procedure(
  name: string,
  durationMin: number,
  price: number,
  professionals: string[],
) {
  return { name, durationMin, priceCents: price * 100, professionals };
}

export const PACKAGES = [
  {
    name: "Pacote de limpeza de pele",
    procedure: "Limpeza de pele",
    sessionsTotal: 4,
    priceCents: 64_000,
  },
  {
    name: "Pacote de drenagem",
    procedure: "Drenagem",
    sessionsTotal: 10,
    priceCents: 135_000,
  },
  {
    name: "Pacote de laser",
    procedure: "Laser",
    sessionsTotal: 6,
    priceCents: 65_000,
  },
];

export const CLIENTS = [
  "Beatriz Lima",
  "Renata Costa",
  "Mariana Souza",
  "Larissa Melo",
  "Paula Ribeiro",
  "Carla Nunes",
  "Patrícia Gomes",
  "Fernanda Alves",
  "Aline Rocha",
  "Simone Dias",
].map((name, index) => ({
  name,
  phone: `(11) 90000-00${String(index + 1).padStart(2, "0")}`,
}));

export type SeedAppointment = {
  client: string;
  procedure: string;
  professional: string;
  startsAt: Date;
  endsAt: Date;
  status: AppointmentStatus;
  packageLabel: string | null;
  reminderSentAt: Date | null;
  /** Without it, `seed`. */
  source?: AppointmentSource;
  /** Without it, the moment of the reset. */
  createdAt?: Date;
};

export type SeedConversation = {
  client: string;
  state: ConversationState;
  handoffReason: HandoffReason | null;
  messages: { author: MessageAuthor; body: string; createdAt: Date }[];
};

/** The nearest open date, from `date` on, or back when `step` is -1. */
function openDay(date: string, step: 1 | -1 = 1): string {
  let day = date;
  while (!dayOf(SCHEDULE, day)) day = addDays(day, step);
  return day;
}

/**
 * The schedule and the conversations, relative to `now`.
 *
 * On a closed day, the examples of today go to the next open day. A client can
 * only have missed a time that passed. So, before the opening and on a closed
 * day, the missed appointment goes to the last open day.
 */
export function buildDemo(now: Date): {
  appointments: SeedAppointment[];
  conversations: SeedConversation[];
} {
  const { date: today } = businessNow(now);
  const main = openDay(today);
  const next: string[] = [];
  for (let day = main; next.length < 4; next.push(day)) {
    day = openDay(addDays(day, 1));
  }
  const [first, second, third, fourth] = next as [
    string,
    string,
    string,
    string,
  ];
  const missed =
    businessInstant(main, "09:00") <= now
      ? main
      : openDay(addDays(main, -1), -1);

  const at = (
    date: string,
    time: string,
    client: string,
    name: string,
    professional: string,
    status: AppointmentStatus,
    extra: Partial<SeedAppointment> = {},
  ): SeedAppointment => {
    const startsAt = businessInstant(date, time);
    const { durationMin } = PROCEDURES.find((item) => item.name === name)!;
    return {
      client,
      procedure: name,
      professional,
      startsAt,
      endsAt: new Date(startsAt.getTime() + durationMin * MINUTE),
      status,
      packageLabel: null,
      reminderSentAt: null,
      ...extra,
    };
  };

  // On Saturday, the whole day has to fit in the morning.
  const short = dayOf(SCHEDULE, main)?.to === "13:00";
  const time = (weekday: string, saturday: string) =>
    short ? saturday : weekday;
  const laserTime = time("15:00", "11:30");
  const ago = (minutes: number) => new Date(now.getTime() - minutes * MINUTE);
  // The agent books the laser in a talk that is always before it.
  const booked = new Date(
    Math.min(ago(60).getTime(), businessInstant(main, "09:15").getTime()),
  );
  const reminded = main === today && {
    reminderSentAt: businessInstant(addDays(today, -1), "18:00"),
  };

  const appointments = [
    at(missed, "09:00", "Beatriz Lima", "Limpeza de pele", JULIANA, "missed"),
    at(main, "10:30", "Renata Costa", "Drenagem", JULIANA, "pending", {
      packageLabel: "4/10",
      ...reminded,
    }),
    at(main, "11:00", "Mariana Souza", "Peeling químico", CAMILA, "confirmed"),
    at(main, laserTime, "Larissa Melo", "Laser", JULIANA, "confirmed", {
      packageLabel: "2/6",
      source: "agent",
      createdAt: booked,
    }),
    at(
      main,
      time("14:00", "09:30"),
      "Patrícia Gomes",
      "Microagulhamento",
      CAMILA,
      "confirmed",
    ),
    at(
      main,
      time("15:30", "12:00"),
      "Paula Ribeiro",
      "Toxina botulínica",
      CAMILA,
      "pending",
    ),
    at(
      main,
      time("16:30", "12:00"),
      "Carla Nunes",
      "Limpeza de pele",
      JULIANA,
      "confirmed",
    ),
    at(
      main,
      time("17:00", "12:30"),
      "Fernanda Alves",
      "Toxina botulínica",
      CAMILA,
      "confirmed",
    ),
    // All in the morning, because any of these days can be a Saturday.
    at(first, "10:00", "Carla Nunes", "Peeling químico", CAMILA, "pending"),
    at(first, "11:30", "Aline Rocha", "Drenagem", JULIANA, "confirmed"),
    at(second, "09:30", "Simone Dias", "Laser", JULIANA, "confirmed"),
    at(second, "11:00", "Beatriz Lima", "Limpeza de pele", JULIANA, "pending"),
    at(third, "10:00", "Mariana Souza", "Microagulhamento", CAMILA, "pending"),
    at(
      fourth,
      "09:00",
      "Aline Rocha",
      "Radiofrequência facial",
      JULIANA,
      "pending",
    ),
  ];

  const when =
    main === today ? "hoje" : `dia ${main.slice(8)}/${main.slice(5, 7)}`;
  /** A talk with one message a minute, the last one at `end`. */
  const talk = (
    end: Date,
    lines: [MessageAuthor, string][],
  ): SeedConversation["messages"] =>
    lines.map(([author, body], index) => ({
      author,
      body,
      createdAt: new Date(end.getTime() - (lines.length - 1 - index) * MINUTE),
    }));

  const conversations: SeedConversation[] = [
    {
      client: "Renata Costa",
      state: "needs_reception",
      handoffReason: "health",
      messages: talk(ago(4), [
        ["client", "Oi! E quanto fica a sessão avulsa?"],
        ["agent", "A sessão avulsa de drenagem custa R$ 150,00."],
        ["client", "Posso fazer a drenagem estando grávida de 3 meses?"],
        [
          "agent",
          "Essa dúvida é melhor com a nossa equipe. Já chamei a recepção.",
        ],
      ]),
    },
    {
      client: "Paula Ribeiro",
      state: "needs_reception",
      handoffReason: "reschedule",
      messages: talk(ago(12), [
        [
          "client",
          `Preciso remarcar a toxina de ${when}, surgiu um imprevisto`,
        ],
        ["agent", "Vou chamar a recepção para te ajudar com isso."],
      ]),
    },
    {
      client: "Larissa Melo",
      state: "agent",
      handoffReason: null,
      messages: talk(booked, [
        ["client", `Oi, tem horário para o laser ${when}?`],
        ["agent", `Tenho às ${laserTime} com a Juliana. Posso agendar?`],
        ["client", "Pode sim!"],
        ["agent", `Agendado: Laser ${when}, às ${laserTime}, com Juliana.`],
      ]),
    },
  ];
  return { appointments, conversations };
}

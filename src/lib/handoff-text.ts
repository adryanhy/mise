import type { ConversationSummary } from "@/server/panel/conversations";
import type { getTerms } from "./terms";

type Reason = ConversationSummary["handoffReason"];
type T = ReturnType<typeof getTerms>["t"];

/** Why the agent called the reception, in a few words. */
export function handoffTitle(reason: Reason, t: T): string {
  switch (reason) {
    case "health":
      return t("duvida_restrita");
    case "reschedule":
      return "Quer remarcar";
    case "cancel":
      return "Quer cancelar";
    default:
      return "Precisa de você";
  }
}

/** What happened, and what changes when the reception takes the conversation. */
export function handoffText(reason: Reason, t: T): string {
  const why = {
    health: "Ele não dá orientação de saúde.",
    reschedule: "Ele não remarca horários.",
    cancel: "Ele não cancela horários.",
    human: "Pediram para falar com uma pessoa.",
    unknown: "Ele não tem essa informação.",
  }[reason ?? "unknown"];
  return `${why} Ao assumir, ele para de responder a ${t("cliente_desta")} até você devolver.`;
}

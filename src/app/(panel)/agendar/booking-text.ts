import { newClientSchema } from "@/lib/validation/panel";
import type { ClientChoice } from "./client-field";

/** What is still missing, in the order of the screen, or null. */
export function missingText(
  form: {
    client: ClientChoice;
    hasProcedure: boolean;
    hasProfessional: boolean;
    hasTime: boolean;
  },
  terms: { theClient: string; procedure: string; professional: string },
): string | null {
  const { client } = form;
  if (client.type === "new") {
    const { name, phone } = newClientSchema.shape;
    if (!name.safeParse(client.name).success) return "Escreva o nome";
    if (!phone.safeParse(client.phone).success) {
      return "Escreva o telefone com DDD";
    }
  } else if (!client.found) {
    return `Escolha ${terms.theClient}`;
  }
  if (!form.hasProcedure) return `Escolha o ${terms.procedure}`;
  if (!form.hasProfessional) return `Escolha o ${terms.professional}`;
  if (!form.hasTime) return "Escolha um horário";
  return null;
}

/** `isTime`: the list of times is old. Without `error`, there was no answer. */
export function bookingError(error: string | undefined): {
  text: string;
  isTime: boolean;
} {
  switch (error) {
    case "SLOT_TAKEN":
      return {
        text: "Esse horário acabou de ser ocupado. Escolha outro.",
        isTime: true,
      };
    case "PAST":
      return { text: "Esse horário já passou. Escolha outro.", isTime: true };
    case "CLOSED":
    case "OUTSIDE_HOURS":
    case "NOT_QUALIFIED":
      return {
        text: "Esse horário não está mais disponível. Escolha outro.",
        isTime: true,
      };
    case "NOT_FOUND":
      return {
        text: "Esse cadastro não existe mais. Busque de novo.",
        isTime: false,
      };
    case "INVALID":
      return { text: "Confira o nome e o telefone.", isTime: false };
    default:
      return {
        text: "Não deu para agendar. O que você preencheu continua aqui.",
        isTime: false,
      };
  }
}

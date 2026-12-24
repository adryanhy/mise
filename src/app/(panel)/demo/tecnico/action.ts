"use server";

import { notFound, redirect } from "next/navigation";
import {
  readScheduleForm,
  toScheduleInput,
} from "@/lib/validation/schedule-form";
import { getEnv } from "@/lib/env";
import { requireUser } from "@/server/auth";
import {
  bookByReception,
  handBack,
  markMissed,
  resetDemo,
  sendAsClient,
  sendAsReception,
  sendReminder,
  takeOver,
  undoBooking,
  undoHandBack,
  updateHours,
  updatePrice,
} from "../../demo-actions";

type Result = {
  ok: boolean;
  error?: string;
  reason?: string;
  conversationId?: string;
  appointmentId?: string;
};

/** Every form of the page, by the name of its button. */
export async function act(form: FormData): Promise<void> {
  await requireUser();
  if (!getEnv().DEMO_MODE) notFound();

  const read = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value : "";
  };
  const id = read("id");
  const conversationId = read("conversa");

  const run = async (): Promise<Result> => {
    switch (read("acao")) {
      case "cliente":
        return sendAsClient(conversationId || null, read("texto"));
      case "assumir":
        return takeOver(conversationId);
      case "responder":
        return sendAsReception(conversationId, read("texto"));
      case "devolver":
        return handBack(conversationId);
      case "desfazer_devolver":
        return undoHandBack(conversationId);
      case "agendar": {
        const [professionalId = "", startsAt = ""] = read("horario").split("|");
        const clientId = read("cliente");
        return bookByReception({
          client: clientId
            ? { id: clientId }
            : { name: read("nome"), phone: read("telefone") },
          procedureId: read("procedimento"),
          professionalId,
          startsAt,
        });
      }
      case "desfazer_agendar":
        return undoBooking(id);
      case "faltou":
        return markMissed(id);
      case "lembrar":
        return sendReminder(id);
      case "preco":
        return updatePrice(id, read("preco"));
      case "horarios":
        return updateHours(toScheduleInput(readScheduleForm(form)));
      case "recomecar":
        return resetDemo();
      default:
        return { ok: false, error: "INVALID" };
    }
  };
  const result = await run();

  const query = new URLSearchParams({
    dia: read("dia"),
    procedimento: read("procedimento"),
    conversa: result.conversationId ?? conversationId,
    agendamento: result.appointmentId ?? "",
    resultado: result.ok ? "OK" : (result.error ?? result.reason ?? "ERRO"),
  });
  redirect(`/demo/tecnico?${query}`);
}

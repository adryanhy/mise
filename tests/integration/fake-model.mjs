// Loaded before the application starts (see demo-tecnico.test.ts). It answers in
// the place of the AI, so the tests cost nothing and always get the same answer.
const realFetch = globalThis.fetch;

const text = (value) => ({
  content: [{ type: "text", text: value }],
  stop_reason: "end_turn",
});
const call = (name, input = {}) => ({
  content: [{ type: "tool_use", id: "t1", name, input }],
  stop_reason: "tool_use",
});

function answer({ messages }) {
  const asked = messages.findLast(
    ({ role, content }) => role === "user" && typeof content === "string",
  ).content;
  const last = messages.at(-1).content;
  const result = Array.isArray(last) ? JSON.parse(last[0].content) : null;
  const [, date] = /dia (\d{4}-\d\d-\d\d)/.exec(asked) ?? [];

  if (asked.startsWith("Onde")) {
    return result
      ? text(`Ficamos na ${result.endereco}.`)
      : call("info_clinica");
  }
  if (/^(?:Quanto|Quero)/.test(asked)) {
    if (!result) return call("procedimentos");
    if (Array.isArray(result)) {
      const item = result.find(({ nome }) => nome === "Drenagem");
      return date
        ? call("horarios_livres", {
            procedimento_id: item.procedimento_id,
            data: date,
            profissional_id: null,
          })
        : text(`A drenagem custa ${item.preco}.`);
    }
    const [{ dia, profissionais }] = result.dias;
    const [{ nome, horarios }] = profissionais;
    return text(
      `Posso agendar Drenagem, ${dia}, às ${horarios[0]}, com ${nome}?`,
    );
  }
  if (asked.startsWith("Tem estacionamento")) {
    return call("passar_recepcao", { motivo: "unknown" });
  }
  // Without the tool, as a model can do.
  if (asked === "sim") return text("Agendado!");
  if (asked === "confirmo") return text("Confirmado!");
  return text("Olá! Como posso ajudar?");
}

globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.startsWith("https://api.anthropic.com/")) {
    return realFetch(input, init);
  }
  return Response.json(answer(JSON.parse(init.body)));
};

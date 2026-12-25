import type { ReactNode } from "react";
import { Icon, type IconName } from "@/components/icon";

export type TalkMessage = {
  id: string;
  author: "client" | "agent" | "reception" | "system";
  authorName: string | null;
  body: string;
  /** `HH:MM` */
  time: string;
  /** "Hoje" or "qui, 24/12" */
  day: string;
  isFromPriceTable: boolean;
};

// The width is another one in the presentation.
const bubble =
  "max-w-[var(--bubble,82%)] rounded-item px-3 py-2.25 text-[0.9375rem]";
const bubbles = {
  client: `${bubble} self-start rounded-bl-[4px] border-[1.5px] border-line bg-surface`,
  agent: `${bubble} self-end rounded-br-[4px] bg-surface-2`,
  reception: `${bubble} self-end rounded-br-[4px] bg-brand text-on-brand`,
};
const voices = { agent: "Agente", reception: "Recepção" };

/** From one person to the next, only the last message has the signature. */
export function Messages({
  messages,
  clientName,
}: {
  messages: TalkMessage[];
  clientName: string;
}) {
  return messages.map((message, index) => {
    const { id, author, day } = message;
    const next = messages[index + 1];
    const isNewDay = day !== (messages[index - 1]?.day ?? "Hoje");
    const signs =
      next?.author !== author ||
      next.authorName !== message.authorName ||
      next.day !== day;
    return (
      <div key={id} className="contents">
        {isNewDay && <Marker>{day}</Marker>}
        {author === "system" ? (
          <Marker>{message.body}</Marker>
        ) : (
          <>
            <div className={bubbles[author]}>
              <span className="sr-only">
                {author === "client" ? clientName : voices[author]}:{" "}
              </span>
              <p className="whitespace-pre-wrap">{message.body}</p>
              {message.isFromPriceTable && (
                <p className="mt-1 flex items-center gap-1 text-badge font-bold text-muted">
                  <Icon name="document" className="size-3" />
                  Da tabela de preços
                </p>
              )}
              <p
                className={`mt-1 text-right text-[0.6875rem] tabular-nums ${author === "reception" ? "" : "text-muted"}`}
              >
                {message.time}
              </p>
            </div>
            {signs && author === "agent" && (
              <Signature icon="agent">Agente Mise</Signature>
            )}
            {signs && author === "reception" && (
              <Signature icon="person">
                {receptionName(message.authorName)}
              </Signature>
            )}
          </>
        )}
      </div>
    );
  });
}

/** A user without a name already signs "Recepção". */
const receptionName = (name: string | null) =>
  !name || name === "Recepção" ? "Recepção" : `${name} · recepção`;

function Marker({ children }: { children: ReactNode }) {
  return (
    <p className="my-1.5 self-center rounded-2xl bg-surface-2 px-3 py-1 text-center text-badge font-bold text-muted tabular-nums">
      {children}
    </p>
  );
}

function Signature({
  icon,
  children,
}: {
  icon: IconName;
  children: ReactNode;
}) {
  return (
    <p className="mx-0.5 -mt-0.5 mb-1 flex items-center gap-1 self-end text-badge font-bold text-muted">
      <Icon name={icon} className="size-3.25" />
      {children}
    </p>
  );
}

/** What the server does not have yet. `onRetry` is for one that failed. */
export function Unsent({
  text,
  onRetry,
}: {
  text: string;
  onRetry?: () => void;
}) {
  return (
    <>
      <div className={`${bubbles.reception} ${onRetry ? "" : "opacity-60"}`}>
        <p className="whitespace-pre-wrap">{text}</p>
        {!onRetry && (
          <p className="mt-1 text-right text-[0.6875rem]">Enviando…</p>
        )}
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="flex min-h-11 items-center gap-1.5 self-end text-right text-sm font-semibold text-miss-ink"
        >
          <Icon name="alert" />
          Não foi enviada. Tocar para tentar de novo
        </button>
      )}
    </>
  );
}

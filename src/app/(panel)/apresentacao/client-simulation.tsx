"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { Loading, Skeleton } from "@/components/skeleton";
import { subtitleClass } from "@/components/styles";
import { Typing } from "@/components/typing";
import { businessNow } from "@/lib/business-date";
import { initials } from "@/lib/talk-text";
import type { ClientView } from "@/server/demo/client";
import { Composer } from "../conversas/composer";

const PATH = "/api/demo/conversa";
/** The limit that the server accepts. */
const MAX_LENGTH = 500;
const POLL_MS = 2500;
/** After sending: enough for the server to have the message. */
const LOOK_MS = 500;

// In this tab only, so that a reload keeps the conversation.
const STORAGE_KEY = "conversa-da-demo";
export const forgetConversation = () => sessionStorage.removeItem(STORAGE_KEY);

export type SimulationTexts = {
  caption: string;
  opening: string;
  suggestions: string[];
};

type Sending = { text: string; after: string | undefined; isSlow: boolean };

async function readView(id: string): Promise<ClientView | "gone" | null> {
  try {
    const response = await fetch(`${PATH}?conversa=${encodeURIComponent(id)}`);
    if (response.status === 404) return "gone";
    return response.ok ? (await response.json()).view : null;
  } catch {
    return null;
  }
}

/** The id of the conversation, or null when the message was not sent. */
async function post(
  conversationId: string | null,
  text: string,
): Promise<string | null> {
  try {
    const response = await fetch(PATH, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conversationId, text }),
    });
    return response.ok ? (await response.json()).conversationId : null;
  } catch {
    return null;
  }
}

const lastOfClient = (view: ClientView | null) =>
  view?.messages.findLast(({ from }) => from === "client")?.id;

/** Only in the browser, because it starts from what this tab keeps. */
export function ClientSimulation({
  storeName,
  texts,
}: {
  storeName: string;
  texts: SimulationTexts;
}) {
  const router = useRouter();
  const [id, setId] = useState(() => sessionStorage.getItem(STORAGE_KEY));
  const [view, setView] = useState<ClientView | null>(null);
  const [sending, setSending] = useState<Sending | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const isMounted = useRef(true);
  // An old answer that arrives late never replaces a newer one.
  const asked = useRef(0);
  const shown = useRef(0);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  const load = useCallback(async (from: string) => {
    const turn = ++asked.current;
    const answer = await readView(from);
    if (!isMounted.current || !answer || turn < shown.current) return null;
    shown.current = turn;
    if (answer === "gone") {
      forgetConversation();
      setId(null);
      setView(null);
      return null;
    }
    setView(answer);
    return answer;
  }, []);

  useEffect(() => {
    if (!id) return;
    const poll = () => {
      if (document.visibilityState === "visible") void load(id);
    };
    poll();
    const timer = setInterval(poll, POLL_MS);
    return () => clearInterval(timer);
  }, [id, load]);

  async function send(text: string) {
    const after = lastOfClient(view);
    setFailed(null);
    setSending({ text, after, isSlow: false });
    // The list is upside down, so this is its end.
    if (log.current) log.current.scrollTop = 0;
    input.current?.focus();

    const look = setTimeout(() => {
      setSending((item) => item && { ...item, isSlow: true });
      if (id) void load(id);
      router.refresh();
    }, LOOK_MS);
    const sentTo = await post(id, text);
    clearTimeout(look);
    // The demo started again while the agent was answering.
    if (!isMounted.current) return;

    if (sentTo && !id) {
      sessionStorage.setItem(STORAGE_KEY, sentTo);
      setId(sentTo);
    }
    const from = sentTo ?? id;
    const latest = from ? await load(from) : null;
    if (!isMounted.current) return;
    setSending(null);
    // The connection can fail after the server has the message.
    const arrived = latest !== null && lastOfClient(latest) !== after;
    if (!sentTo && !arrived) setFailed(text);
    router.refresh();
  }

  const isTyping = view ? view.agentBusy : (sending?.isSlow ?? false);
  const isPending = sending !== null && lastOfClient(view) === sending.after;
  const isNew = !id && !sending && failed === null;
  return (
    <>
      <div className="flex flex-none items-center gap-2.5 border-y border-line bg-surface px-3.5 py-2.5">
        <span
          aria-hidden="true"
          className="grid size-10 flex-none place-items-center rounded-full bg-brand text-sm font-extrabold text-on-brand"
        >
          {initials(storeName)}
        </span>
        <div className="min-w-0">
          <h2 className="text-[0.9375rem] font-bold">{storeName}</h2>
          <p
            className={`text-badge ${isTyping ? "font-bold text-ok-ink" : "text-muted"}`}
          >
            {isTyping ? "digitando…" : "Atendente virtual · demonstração"}
          </p>
        </div>
      </div>
      <p className="mx-3 mt-2.5 flex flex-none items-center gap-1.5 self-center rounded-2xl border border-line bg-surface px-3 py-1.25 text-badge font-bold text-muted">
        <Icon name="info" className="size-3.5" />
        Demonstração · não use dados reais
      </p>

      {isNew ? (
        <Opening texts={texts} onChoose={(text) => void send(text)} />
      ) : (
        <div
          ref={log}
          role="log"
          aria-label="Conversa da simulação"
          tabIndex={0}
          className="flex min-h-48 flex-1 flex-col-reverse overflow-y-auto [mask-image:linear-gradient(transparent,#000_48px)]"
        >
          <div className="flex flex-col gap-1.5 p-3">
            {!view && !sending && failed === null && (
              <Loading label="Carregando a conversa">
                <Skeleton className="ml-auto h-13 w-3/5 bg-surface!" />
                <Skeleton className="mt-1.5 h-18 w-4/5 bg-surface!" />
              </Loading>
            )}
            <ClientMessages messages={view?.messages ?? []} name={storeName} />
            {sending && isPending && (
              <div
                className={`${bubbles.client} ${isTyping ? "" : "opacity-60"}`}
              >
                <p className="whitespace-pre-wrap">{sending.text}</p>
                {!isTyping && <p className={timeClass}>Enviando…</p>}
              </div>
            )}
            {failed !== null && (
              <Failed text={failed} onRetry={() => void send(failed)} />
            )}
            {isTyping && (
              <Typing
                label="O atendente está digitando"
                className="self-start rounded-bl-[4px]"
              />
            )}
          </div>
        </div>
      )}
      <Composer
        input={input}
        placeholder="Mensagem"
        maxLength={MAX_LENGTH}
        isBlocked={sending !== null || (view?.agentBusy ?? false)}
        onSend={(text) => void send(text)}
        className="border-t border-line bg-surface px-3.5 py-2.5"
      />
    </>
  );
}

const bubble = "max-w-[82%] rounded-item px-3 py-2.25 text-[0.9375rem]";
const bubbles = {
  client: `${bubble} self-end rounded-br-[4px] bg-brand-soft`,
  business: `${bubble} self-start rounded-bl-[4px] border border-line bg-surface`,
};
const timeClass = "mt-1 text-right text-[0.6875rem] text-muted tabular-nums";

export function ClientMessages({
  messages,
  name,
}: {
  messages: ClientView["messages"];
  name: string;
}) {
  return messages.map(({ id, from, body, createdAt }) => (
    <div key={id} className={bubbles[from]}>
      <span className="sr-only">{from === "client" ? "Você" : name}: </span>
      <p className="whitespace-pre-wrap">{body}</p>
      <p className={timeClass}>
        {businessNow(new Date(createdAt)).time}
        {from === "client" && <span aria-hidden="true"> ✓✓</span>}
      </p>
    </div>
  ));
}

export function Failed({
  text,
  onRetry,
}: {
  text: string;
  onRetry: () => void;
}) {
  return (
    <>
      <div className={bubbles.client}>
        <p className="whitespace-pre-wrap">{text}</p>
      </div>
      <button
        type="button"
        onClick={onRetry}
        className="flex min-h-11 items-center gap-1.5 self-end text-right text-sm font-semibold text-miss-ink"
      >
        <Icon name="alert" />
        Não foi enviada. Tocar para tentar de novo
      </button>
    </>
  );
}

export function Opening({
  texts: { opening, suggestions },
  onChoose,
}: {
  texts: SimulationTexts;
  onChoose: (text: string) => void;
}) {
  return (
    <div className="flex flex-1 flex-col overflow-y-auto px-3.5 py-4">
      <div className="my-auto text-center">
        <span className="mx-auto mb-4 grid size-16 place-items-center rounded-full bg-surface">
          <Icon name="retry" className="size-7" />
        </span>
        <h3 className={subtitleClass}>Conversa nova</h3>
        <p className="mt-2 text-[0.9375rem] text-muted">{opening}</p>
      </div>
      <ul className="flex flex-wrap justify-center gap-2 pt-4">
        {suggestions.map((text) => (
          <li key={text}>
            <button
              type="button"
              onClick={() => onChoose(text)}
              className="min-h-11 rounded-3xl border-[1.5px] border-field-line bg-surface px-3.5 py-1.5 text-sm font-bold"
            >
              {text}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

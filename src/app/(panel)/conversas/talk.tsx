"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  startTransition,
  useEffect,
  useOptimistic,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import { Icon, type IconName } from "@/components/icon";
import { buttonClass, subtitleClass } from "@/components/styles";
import { useToast } from "@/components/toast";
import type { ConversationDetail } from "@/server/panel/conversations";
import {
  handBack,
  sendAsReception,
  takeOver,
  undoHandBack,
} from "../demo-actions";
import { Avatar } from "./avatar";
import { Composer } from "./composer";
import { Messages, Unsent, type TalkMessage } from "./messages";
import { talkClass } from "./talk-class";

const NOTHING: string[] = [];

export function Talk({
  id,
  back,
  clientName,
  appointment,
  state,
  agentBusy,
  handoff,
  messages,
  placeholder,
}: {
  id: string;
  back: string;
  clientName: string;
  /** "Drenagem hoje, 10:30 · Pendente" */
  appointment: string;
  state: ConversationDetail["state"];
  agentBusy: boolean;
  handoff: { title: string; text: string };
  messages: TalkMessage[];
  placeholder: string;
}) {
  const router = useRouter();
  const showToast = useToast();
  const [isChanging, startChange] = useTransition();
  // Each one goes away when the answer of the server has the real message.
  const [sending, addSending] = useOptimistic(
    NOTHING,
    (texts, text: string) => [...texts, text],
  );
  const [failed, setFailed] = useState<{ key: number; text: string }[]>([]);
  const lastKey = useRef(0);
  const title = useRef<HTMLHeadingElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  // The button that had the focus goes away when the state changes.
  const movesFocus = useRef(false);

  useEffect(() => {
    if (!movesFocus.current) return;
    movesFocus.current = false;
    (state === "with_reception" ? input : title).current?.focus();
  }, [state]);

  async function change(
    action: typeof takeOver,
    problem: string,
    onDone?: () => void,
  ) {
    const result = await action(id).catch(() => null);
    if (result?.ok) {
      movesFocus.current = true;
      onDone?.();
    } else {
      showToast({ text: problem, icon: "alert" });
    }
    // Also after a refusal, which means that the screen is old.
    if (result) startTransition(() => router.refresh());
  }

  const take = () =>
    startChange(() => change(takeOver, "Não deu para assumir. Tente de novo."));

  const giveBack = () =>
    startChange(() =>
      change(handBack, "Não deu para devolver. Tente de novo.", () =>
        showToast({
          text: "Conversa devolvida ao agente",
          icon: "agent",
          action: {
            label: "Desfazer",
            onPress: () => void change(undoHandBack, "Não deu para desfazer"),
          },
        }),
      ),
    );

  function send(text: string) {
    // The list is upside down, so this is its end.
    if (log.current) log.current.scrollTop = 0;
    startTransition(async () => {
      addSending(text);
      const result = await sendAsReception(id, text).catch(() => null);
      startTransition(() => {
        if (!result?.ok) {
          setFailed((list) => [...list, { key: ++lastKey.current, text }]);
        }
        if (result) router.refresh();
      });
    });
  }

  function sendAgain({ key, text }: { key: number; text: string }) {
    setFailed((list) => list.filter((item) => item.key !== key));
    input.current?.focus();
    send(text);
  }

  const isYours = state === "with_reception";
  return (
    <div className={talkClass}>
      <div className="flex flex-none items-center gap-2.5 border-b border-line py-2 pr-3.5 pl-1.5 md:px-0">
        <Link
          href={back}
          aria-label="Voltar para as conversas"
          className="grid size-[44px] flex-none place-items-center rounded-full"
        >
          <Icon name="back" className="size-5.5" />
        </Link>
        <Avatar name={clientName} />
        <div className="min-w-0 flex-1">
          <h1 ref={title} tabIndex={-1} className="font-bold outline-hidden">
            {clientName}
          </h1>
          <p className="text-cap text-muted tabular-nums">{appointment}</p>
        </div>
      </div>

      {state === "needs_reception" ? (
        <section
          aria-label="O agente chamou você"
          className="on-brand mx-3.5 mt-3 flex-none rounded-block bg-brand px-4.5 py-4 text-on-brand md:mx-0"
        >
          <p className="flex items-center gap-1.5 text-cap font-bold">
            <Icon name="alert" />
            {handoff.title}
          </p>
          <h2 className={`mt-1 ${subtitleClass}`}>O agente chamou você</h2>
          <p className="mt-1.5 text-sm">{handoff.text}</p>
          <button
            type="button"
            onClick={take}
            disabled={isChanging}
            className={`mt-3.5 w-full ${buttonClass.onBrand}`}
          >
            Assumir conversa
          </button>
        </section>
      ) : isYours ? (
        <Band
          icon="person"
          title="Com você agora"
          text="Agente pausado"
          action="Devolver ao agente"
          onPress={giveBack}
          isDisabled={isChanging}
        />
      ) : (
        <Band
          icon="agent"
          title="Com o agente"
          text={agentBusy ? "Respondendo…" : "Ele responde sozinho"}
          action="Assumir conversa"
          onPress={take}
          isDisabled={isChanging}
        />
      )}

      {/* Upside down, it opens at the last message and stays there. */}
      <div
        ref={log}
        role="log"
        aria-label="Mensagens"
        tabIndex={0}
        className="flex min-h-48 flex-1 flex-col-reverse overflow-y-auto"
      >
        <div className="flex flex-col gap-1.5 px-3.5 py-3 md:px-0">
          <Messages messages={messages} clientName={clientName} />
          {failed.map((item) => (
            <Unsent
              key={item.key}
              text={item.text}
              onRetry={() => sendAgain(item)}
            />
          ))}
          {sending.map((text, index) => (
            <Unsent key={`sending-${index}`} text={text} />
          ))}
        </div>
      </div>

      {isYours && (
        <Composer input={input} placeholder={placeholder} onSend={send} />
      )}
    </div>
  );
}

function Band({
  icon,
  title,
  text,
  action,
  onPress,
  isDisabled,
}: {
  icon: IconName;
  title: ReactNode;
  text: string;
  action: string;
  onPress: () => void;
  isDisabled: boolean;
}) {
  return (
    <div className="mx-3.5 mt-2.5 flex flex-none flex-wrap items-center gap-2.5 rounded-item bg-surface-2 py-2 pr-2 pl-3.5 text-sm md:mx-0">
      <Icon name={icon} className="size-5" />
      <p className="min-w-0 flex-1">
        <span className="block font-bold">{title}</span>
        {text}
      </p>
      <button
        type="button"
        onClick={onPress}
        disabled={isDisabled}
        className={`${buttonClass.small} disabled:opacity-60`}
      >
        {action}
      </button>
    </div>
  );
}

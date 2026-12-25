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
import { StatusPill } from "@/components/status-pill";
import { buttonClass, subtitleClass } from "@/components/styles";
import { useToast } from "@/components/toast";
import { Typing } from "@/components/typing";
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
  isBeside,
  clientName,
  details,
  state,
  agentBusy,
  handoff,
  messages,
  placeholder,
}: {
  id: string;
  back: string;
  /** Next to the list, in the presentation. */
  isBeside: boolean;
  clientName: string;
  /** "Drenagem hoje, 10:30 · Pendente" */
  details: string;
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
  // Next to the list, the title of the page is the one of the list.
  const Title = isBeside ? "h2" : "h1";
  return (
    <div className={isBeside ? "flex h-full flex-col" : talkClass}>
      {/* Next to the list, a call takes this place: the list has the name. */}
      {!(isBeside && state === "needs_reception") && (
        <div
          className={`flex flex-none items-center border-b border-line ${isBeside ? "flex-wrap gap-3 pb-3" : "gap-2.5 py-2 pr-3.5 pl-1.5 md:px-0"}`}
        >
          {!isBeside && (
            <Link
              href={back}
              aria-label="Voltar para as conversas"
              className="grid size-[44px] flex-none place-items-center rounded-full"
            >
              <Icon name="back" className="size-5.5" />
            </Link>
          )}
          <Avatar name={clientName} />
          <div className={isBeside ? "flex-[1_1_11rem]" : "min-w-0 flex-1"}>
            <Title
              ref={title}
              tabIndex={-1}
              className="font-bold outline-hidden"
            >
              {clientName}
            </Title>
            <p className="text-cap text-muted tabular-nums">{details}</p>
          </div>
          {isBeside && (
            <>
              <StatusPill
                tone={isYours ? "neutral" : "ok"}
                icon={isYours ? "person" : "agent"}
              >
                {isYours ? "Com você" : "Com o agente"}
              </StatusPill>
              <button
                type="button"
                onClick={isYours ? giveBack : take}
                disabled={isChanging}
                className={`${buttonClass.small} disabled:opacity-60`}
              >
                {isYours ? "Devolver ao agente" : "Assumir conversa"}
              </button>
            </>
          )}
        </div>
      )}

      {state === "needs_reception" ? (
        <section
          aria-label="O agente chamou você"
          className={`on-brand flex-none rounded-block bg-brand px-4.5 py-4 text-on-brand ${isBeside ? "flex flex-wrap items-center gap-x-4" : "mx-3.5 mt-3 md:mx-0"}`}
        >
          <div className="flex-[1_1_12rem]">
            <p className="flex items-center gap-1.5 text-cap font-bold">
              <Icon name="alert" />
              {handoff.title}
            </p>
            <h2 className={`mt-1 ${subtitleClass}`}>O agente chamou você</h2>
            <p className="mt-1.5 text-sm">{handoff.text}</p>
          </div>
          <button
            type="button"
            onClick={take}
            disabled={isChanging}
            className={`${isBeside ? "my-1" : "mt-3.5 w-full"} ${buttonClass.onBrand}`}
          >
            Assumir conversa
          </button>
        </section>
      ) : isBeside ? null : isYours ? (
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
        <div
          className={`flex flex-col gap-1.5 px-3.5 py-3 md:px-0 ${isBeside ? "[--bubble:66%]" : ""}`}
        >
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
          {isBeside && agentBusy && (
            <Typing
              label="O agente está digitando"
              className="self-end rounded-br-[4px]"
            />
          )}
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

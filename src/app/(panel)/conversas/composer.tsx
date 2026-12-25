"use client";

import { useState, type RefObject } from "react";
import { Icon } from "@/components/icon";
import { roundButtonClass } from "@/components/styles";

export function Composer({
  input,
  placeholder,
  onSend,
  maxLength = 1000,
  isBlocked = false,
  className = "border-t border-line px-3.5 pt-2.5 pb-4 md:px-0 md:pb-0",
}: {
  input: RefObject<HTMLTextAreaElement | null>;
  placeholder: string;
  onSend: (text: string) => void;
  /** The limit that the server accepts. */
  maxLength?: number;
  /** The person can write, but not send yet. */
  isBlocked?: boolean;
  className?: string;
}) {
  const [text, setText] = useState("");
  const message = text.trim();

  function send() {
    if (!message || isBlocked) return;
    setText("");
    onSend(message);
    // The button has nothing more to send, and the person goes on writing.
    input.current?.focus();
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
      className={`flex flex-none items-end gap-2 ${className}`}
    >
      <textarea
        ref={input}
        rows={1}
        value={text}
        maxLength={maxLength}
        aria-label={placeholder}
        placeholder={placeholder}
        enterKeyHint="send"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          // Enter also ends an accent or a word of some keyboards.
          if (
            event.key === "Enter" &&
            !event.shiftKey &&
            !event.nativeEvent.isComposing
          ) {
            event.preventDefault();
            send();
          }
        }}
        className="field-sizing-content max-h-32 min-h-12 min-w-0 flex-1 resize-none rounded-[26px] border-[1.5px] border-field-line bg-surface px-4 py-3 leading-snug placeholder:text-muted focus-visible:border-brand-ink focus-visible:ring-4 focus-visible:ring-focus-ring focus-visible:outline-hidden"
      />
      <button
        type="submit"
        aria-label="Enviar"
        disabled={!message || isBlocked}
        className={roundButtonClass.brand}
      >
        <Icon name="send" className="size-5.5" />
      </button>
    </form>
  );
}

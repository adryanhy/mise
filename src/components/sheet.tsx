"use client";

import {
  useEffect,
  useId,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { subtitleClass } from "./styles";

/**
 * A sheet that comes from the bottom. The <dialog> of the browser keeps the
 * focus inside, closes with Esc and gives the focus back.
 */
export function Sheet({
  isOpen,
  onClose,
  title,
  initialFocus,
  children,
}: {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  /** For a question that destroys something: the button that cancels. */
  initialFocus?: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!isOpen) return dialog.current?.close();
    if (!dialog.current?.open) dialog.current?.showModal();
    initialFocus?.current?.focus();
  }, [isOpen, initialFocus]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        // The content covers the dialog, so this is the area around it.
        if (event.target === event.currentTarget) onClose();
      }}
      className="mx-auto mt-auto mb-0 max-h-[90dvh] w-full max-w-lg translate-y-0 overflow-y-auto rounded-t-block bg-surface text-ink transition-transform duration-(--dur-base) ease-(--ease) backdrop:bg-scrim starting:open:translate-y-8"
    >
      <div className="px-5 pt-2.5 pb-6">
        <div className="mx-auto mb-4 h-1.25 w-10 rounded-full bg-line" />
        <h2 id={titleId} className={subtitleClass}>
          {title}
        </h2>
        {children}
      </div>
    </dialog>
  );
}

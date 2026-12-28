import type { ReactNode } from "react";
import { Icon, type IconName } from "@/components/icon";

/** Something to know before going on. It is not an error. */
export function Notice({
  icon,
  className = "",
  children,
}: {
  icon: IconName;
  className?: string;
  children: ReactNode;
}) {
  // The sizes in px do not grow with the text, so that at 200% a word like
  // "agendamento" still fits in the sheet of a phone.
  return (
    <div
      className={`flex items-start gap-[10px] rounded-item bg-pend-bg px-[16px] py-3.5 text-[0.9375rem] font-semibold text-pend-ink ${className}`}
    >
      <Icon name={icon} className="mt-0.5 size-[18px]" />
      <p className="min-w-0">{children}</p>
    </div>
  );
}

/** Null without any, because then there is nothing to know. */
export function futureText(count: number): string | null {
  if (count < 1) return null;
  return count === 1
    ? "1 agendamento futuro continua marcado."
    : `${count} agendamentos futuros continuam marcados.`;
}

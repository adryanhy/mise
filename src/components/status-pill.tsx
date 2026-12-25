import type { ReactNode } from "react";
import { Icon, type IconName } from "./icon";

const tones = {
  ok: { icon: "check", className: "bg-ok-bg text-ok-ink" },
  pending: { icon: "clock", className: "bg-pend-bg text-pend-ink" },
  missed: { icon: "cross", className: "bg-miss-bg text-miss-ink" },
  neutral: { icon: "info", className: "bg-surface-2 text-muted" },
} satisfies Record<string, { icon: IconName; className: string }>;

/** Always with an icon: the color alone does not say the status. */
export function StatusPill({
  tone,
  icon = tones[tone].icon,
  children,
}: {
  tone: keyof typeof tones;
  icon?: IconName;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex min-h-7.5 max-w-full flex-none items-center gap-1.5 rounded-full px-2.5 text-badge font-extrabold ${tones[tone].className}`}
    >
      <Icon name={icon} />
      {children}
    </span>
  );
}

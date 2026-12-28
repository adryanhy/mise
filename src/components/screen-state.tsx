import type { ReactNode } from "react";
import { Icon, type IconName } from "./icon";
import { buttonClass, subtitleClass } from "./styles";

const tones = {
  neutral: "bg-surface-2",
  ok: "bg-ok-bg text-ok-ink",
  error: "bg-miss-bg text-miss-ink",
};

/** A screen, or a list, with nothing to show. `action` is one button or link. */
export function EmptyState({
  icon,
  tone = "neutral",
  title,
  text,
  action,
}: {
  icon: IconName;
  tone?: keyof typeof tones;
  title: string;
  text?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center px-[16px] py-16 text-center">
      <div
        className={`mb-4 grid size-16 place-items-center rounded-full ${tones[tone]}`}
      >
        <Icon name={icon} className="size-7" />
      </div>
      <h2 className={`${subtitleClass} text-[length:min(1.625rem,12vw)]!`}>
        {title}
      </h2>
      {text && <p className="mt-2 text-[0.9375rem] text-muted">{text}</p>}
      {action && <div className="mt-5 grid w-full grid-cols-1">{action}</div>}
    </div>
  );
}

/** `what` has its article, such as "a agenda". */
export function ErrorState({
  what,
  onRetry,
}: {
  what: string;
  onRetry: () => void;
}) {
  return (
    <div role="alert">
      <EmptyState
        icon="offline"
        tone="error"
        title={`Não deu para carregar ${what}`}
        text="Confira a internet e tente de novo. Nada foi perdido."
        action={
          <button
            type="button"
            onClick={onRetry}
            className={buttonClass.primary}
          >
            <Icon name="retry" className="size-4.5" />
            Tentar de novo
          </button>
        }
      />
    </div>
  );
}

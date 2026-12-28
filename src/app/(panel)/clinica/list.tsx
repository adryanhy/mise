import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "@/components/icon";
import { SavedRow } from "./saved-row";

export const groupClass =
  "divide-y divide-line overflow-hidden rounded-block bg-surface-2";
export const headingClass = "mb-2 px-1 text-sm font-extrabold";
export const noteClass = "mt-2 px-1 text-cap text-muted";
/** The focus stays inside, because the group cuts what is outside. */
export const rowClass =
  "flex min-h-14 w-full items-center gap-x-3 px-[16px] py-2.5 text-left focus-visible:-outline-offset-2";

/** One row of a group. With `href` it opens; `isReadOnly` says that it does not. */
export function Row({
  title,
  detail,
  value,
  href,
  isReadOnly,
  isSaved = false,
  isOff = false,
  warning,
  leading,
}: {
  title: string;
  detail?: string;
  value?: string;
  href?: string;
  isReadOnly?: boolean;
  isSaved?: boolean;
  /** The agent does not offer it. `detail` says so too. */
  isOff?: boolean;
  /** After `detail`: something that the agent cannot use as it is. */
  warning?: string | false;
  leading?: ReactNode;
}) {
  const content = (
    <>
      {leading}
      <span className="min-w-0 flex-1 basis-32">
        {/* The limit keeps a long word whole. */}
        <span
          className={`block text-[length:min(1rem,8vw)] font-bold ${isOff ? "text-muted" : ""}`}
        >
          {title}
        </span>
        {(detail || warning) && (
          <span className="block text-cap text-muted tabular-nums">
            {detail}
            {detail && warning && " · "}
            {warning && (
              <span className="font-bold text-pend-ink">{warning}</span>
            )}
          </span>
        )}
      </span>
      {(value || href || isReadOnly) && (
        <span className="ml-auto flex items-center gap-3 text-sm font-bold text-muted tabular-nums">
          {value}
          {isReadOnly && <span className="text-badge">Só leitura</span>}
          {href && <Icon name="chevron" className="size-4.5" />}
        </span>
      )}
    </>
  );
  // With very large letters, the value goes below the title.
  const className = `${rowClass} flex-wrap`;
  return (
    <SavedRow isSaved={isSaved}>
      {href ? (
        <Link href={href} className={className}>
          {content}
        </Link>
      ) : (
        <div className={className}>{content}</div>
      )}
    </SavedRow>
  );
}

/** The end of a list: what the agent does not offer now. */
export function InactiveList({
  count,
  children,
}: {
  count: number;
  children: ReactNode;
}) {
  if (!count) return null;
  return (
    <section aria-labelledby="inactive" className="mt-6">
      <h2 id="inactive" className={headingClass}>
        Desativados · {count}
      </h2>
      <ul className={groupClass}>{children}</ul>
      <p className={noteClass}>
        O agente não oferece estes. Abra para reativar ou apagar.
      </p>
    </section>
  );
}

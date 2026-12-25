"use client";

import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/icon";
import { EmptyState } from "@/components/screen-state";
import { StatusPill } from "@/components/status-pill";
import {
  buttonClass,
  inputClass,
  labelClass,
  roundButtonClass,
  titleClass,
} from "@/components/styles";
import { Avatar } from "./avatar";

export type Row = {
  id: string;
  href: string;
  name: string;
  time: string;
  preview: string;
  isByAgent: boolean;
  /** "yours" is what the reception took, and "solved" is of the agent today. */
  kind: "waiting" | "yours" | "solved" | "agent";
  pill: string | null;
  /** Open next to the list, in the presentation. */
  isOpen?: boolean;
};

const plain = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function ConversationList({
  rows,
  showsAgent,
  hrefs,
}: {
  rows: Row[];
  showsAgent: boolean;
  hrefs: { you: string; agent: string };
}) {
  // Null while the search is closed.
  const [query, setQuery] = useState<string | null>(null);
  const searchButton = useRef<HTMLButtonElement>(null);

  const of = (...kinds: Row["kind"][]) =>
    rows.filter(({ kind }) => kinds.includes(kind));
  const waiting = of("waiting");
  const withAgent = of("agent", "solved");

  function closeSearch() {
    setQuery(null);
    searchButton.current?.focus();
  }

  return (
    <>
      {/* With very large letters, the button goes below the title, and the
          title uses the margin of the page, to keep its word in one piece. */}
      <div className="flex flex-wrap items-end gap-3 px-1">
        <h1
          className={`-mr-3 min-w-0 ${titleClass} text-[length:min(var(--text-title),15vw)]!`}
        >
          Conversas
        </h1>
        <button
          ref={searchButton}
          type="button"
          aria-label={query === null ? "Buscar" : "Fechar a busca"}
          aria-expanded={query !== null}
          onClick={() => (query === null ? setQuery("") : closeSearch())}
          className={`ml-auto ${roundButtonClass.soft}`}
        >
          <Icon name={query === null ? "search" : "close"} className="size-5" />
        </button>
      </div>

      {query !== null ? (
        <Found
          rows={rows}
          query={query}
          onChange={setQuery}
          onClose={closeSearch}
        />
      ) : (
        <>
          <nav aria-label="Filtro" className="mt-3 flex flex-wrap gap-1.5">
            <Chip
              href={hrefs.you}
              isActive={!showsAgent}
              count={waiting.length}
              isHot={waiting.length > 0}
            >
              Para você
            </Chip>
            <Chip
              href={hrefs.agent}
              isActive={showsAgent}
              count={withAgent.length}
            >
              Com o agente
            </Chip>
          </nav>
          {showsAgent ? (
            withAgent.length > 0 ? (
              <Rows rows={withAgent} />
            ) : (
              <EmptyState
                icon="chat"
                title="Nenhuma conversa"
                text="As conversas que o agente responde aparecem aqui."
              />
            )
          ) : (
            <ForYou
              waiting={waiting}
              yours={of("yours")}
              solved={of("solved")}
              agentHref={hrefs.agent}
            />
          )}
        </>
      )}
    </>
  );
}

function Chip({
  href,
  isActive,
  count,
  isHot = false,
  children,
}: {
  href: string;
  isActive: boolean;
  count: number;
  isHot?: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={isActive ? "true" : undefined}
      className="flex min-h-11 items-center gap-1.5 rounded-full border-[1.5px] border-line px-3.5 text-sm font-bold text-muted aria-[current]:border-2 aria-[current]:border-ink aria-[current]:text-ink"
    >
      {children}
      <span
        className={`grid min-h-5 min-w-5 place-items-center rounded-full px-1.25 text-[0.6875rem] tabular-nums ${isHot ? "bg-brand text-on-brand" : "bg-surface-2 text-muted"}`}
      >
        {count}
      </span>
    </Link>
  );
}

function ForYou({
  waiting,
  yours,
  solved,
  agentHref,
}: {
  waiting: Row[];
  yours: Row[];
  solved: Row[];
  agentHref: string;
}) {
  if (waiting.length + yours.length === 0) {
    return (
      <EmptyState
        icon="check"
        tone="ok"
        title="Tudo em dia"
        text="O agente está cuidando das conversas. Quando ele precisar de você, a conversa aparece aqui."
        action={
          <Link href={agentHref} className={buttonClass.outline}>
            Ver conversas com o agente
          </Link>
        }
      />
    );
  }
  return (
    <>
      <Rows rows={waiting} />
      {yours.length > 0 && (
        <Section title="Com você agora">
          <Rows rows={yours} />
        </Section>
      )}
      {solved.length > 0 && (
        <Section title="Resolvidas pelo agente hoje">
          <Rows rows={solved} />
        </Section>
      )}
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h2 className="px-1 pt-3.5 pb-1 text-cap font-bold text-muted">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Rows({ rows }: { rows: Row[] }) {
  return (
    <ul className="mt-1">
      {rows.map((row) => (
        <li key={row.id}>
          <Link
            href={row.href}
            aria-current={row.isOpen ? "true" : undefined}
            className="flex flex-wrap gap-3 rounded-item px-1 py-3 -outline-offset-2 outline-ink hover:bg-surface-2 aria-[current]:bg-surface-2 aria-[current]:*:first:bg-surface aria-[current]:not-focus-visible:outline-2 md:px-3"
          >
            <Avatar name={row.name} />
            {/* Goes below the avatar with very large letters. */}
            <span className="min-w-0 flex-[1_1_8rem]">
              <span className="flex flex-wrap justify-between gap-x-2">
                <span className="min-w-0 font-bold">{row.name}</span>
                <span className="text-badge font-semibold text-muted tabular-nums">
                  {row.time}
                </span>
              </span>
              <span className="mt-0.5 flex items-center gap-1.25 text-sm text-muted">
                {row.isByAgent && <Icon name="agent" />}
                <span className="truncate">{row.preview}</span>
              </span>
              {row.pill && (
                <span className="mt-2 block">
                  <Pill row={row} />
                </span>
              )}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Pill({ row: { kind, pill } }: { row: Row }) {
  if (kind === "waiting") {
    return (
      <StatusPill tone="pending" icon="alert">
        {pill}
      </StatusPill>
    );
  }
  return kind === "yours" ? (
    <StatusPill tone="neutral" icon="person">
      {pill}
    </StatusPill>
  ) : (
    <StatusPill tone="ok" icon="agent">
      {pill}
    </StatusPill>
  );
}

function Found({
  rows,
  query,
  onChange,
  onClose,
}: {
  rows: Row[];
  query: string;
  onChange: (query: string) => void;
  onClose: () => void;
}) {
  const found = rows.filter(({ name }) =>
    plain(name).includes(plain(query.trim())),
  );
  return (
    <>
      <label htmlFor="busca" className={`mt-3 ${labelClass}`}>
        Buscar por nome
      </label>
      <input
        id="busca"
        type="search"
        autoFocus
        autoComplete="off"
        value={query}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
        }}
        className={inputClass}
      />
      <p role="status" className="sr-only">
        {found.length === 1 ? "1 conversa" : `${found.length} conversas`}
      </p>
      {found.length > 0 ? (
        <Rows rows={found} />
      ) : (
        <EmptyState
          icon="search"
          title="Nenhuma conversa encontrada"
          text="Confira o nome e tente de novo."
        />
      )}
    </>
  );
}

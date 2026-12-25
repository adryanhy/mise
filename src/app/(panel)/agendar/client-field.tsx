"use client";

import { useEffect, useRef, useState } from "react";
import { FormError } from "@/components/form-error";
import { Icon } from "@/components/icon";
import { inputClass, labelClass, linkClass } from "@/components/styles";
import type { FoundClient } from "@/server/panel/agenda";
import { searchClients } from "../demo-actions";

export type ClientChoice =
  | { type: "search"; found: FoundClient | null }
  | { type: "new"; name: string; phone: string };

const WAIT_MS = 300;

export function ClientField({
  value,
  onChange,
  terms,
}: {
  value: ClientChoice;
  onChange: (value: ClientChoice) => void;
  terms: { client: string; theClient: string; newClient: string };
}) {
  // Not when the screen opens, which would open the keyboard of the phone.
  const [isBack, setIsBack] = useState(false);
  const label = terms.client[0]!.toUpperCase() + terms.client.slice(1);
  if (value.type === "new") {
    return (
      <fieldset>
        <legend className={labelClass}>{terms.newClient}</legend>
        <div className="space-y-3">
          <div>
            <label htmlFor="name" className={labelClass}>
              Nome
            </label>
            <input
              id="name"
              autoFocus
              autoComplete="off"
              maxLength={80}
              value={value.name}
              onChange={(event) =>
                onChange({ ...value, name: event.target.value })
              }
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="phone" className={labelClass}>
              Telefone
            </label>
            <input
              id="phone"
              type="tel"
              autoComplete="off"
              maxLength={20}
              placeholder="(11) 98765-4321"
              value={value.phone}
              onChange={(event) =>
                onChange({ ...value, phone: event.target.value })
              }
              className={`${inputClass} placeholder:text-muted`}
            />
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setIsBack(true);
            onChange({ type: "search", found: null });
          }}
          className={linkClass}
        >
          Voltar para a busca
        </button>
      </fieldset>
    );
  }
  return (
    <ClientSearch
      label={label}
      found={value.found}
      onFound={(found) => onChange({ type: "search", found })}
      onNew={(name) => onChange({ type: "new", name, phone: "" })}
      newLabel={terms.newClient}
      autoFocus={isBack}
    />
  );
}

function ClientSearch({
  label,
  found,
  onFound,
  onNew,
  newLabel,
  autoFocus,
}: {
  label: string;
  found: FoundClient | null;
  onFound: (client: FoundClient | null) => void;
  /** Receives what was typed, when it can be a name. */
  onNew: (name: string) => void;
  newLabel: string;
  autoFocus: boolean;
}) {
  const [text, setText] = useState(found?.name ?? "");
  const [results, setResults] = useState<FoundClient[] | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const query = found ? "" : text.trim();

  useEffect(() => {
    if (!query) return;
    // An old answer never replaces a newer one.
    let isCurrent = true;
    const timer = setTimeout(async () => {
      const answer = await searchClients(query).catch(() => null);
      if (!isCurrent) return;
      setHasFailed(!answer);
      setResults(answer ? (answer.ok ? answer.clients : []) : null);
    }, WAIT_MS);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [query]);

  function choose(client: FoundClient) {
    setText(client.name);
    setResults(null);
    onFound(client);
    // The button that had the focus is gone.
    input.current?.focus();
  }

  return (
    <div>
      <label htmlFor="client" className={labelClass}>
        {label}
      </label>
      {/* Wraps with large letters, so that the name is never cut. */}
      <div className="flex min-h-13 flex-wrap items-center gap-x-2 rounded-input border-[1.5px] border-field-line bg-surface px-3.5 has-focus-visible:border-2 has-focus-visible:border-brand-ink has-focus-visible:ring-4 has-focus-visible:ring-focus-ring">
        <Icon name="search" className="size-4.5 text-muted" />
        <input
          ref={input}
          id="client"
          autoFocus={autoFocus}
          type="text"
          autoComplete="off"
          maxLength={80}
          placeholder="Nome ou telefone"
          aria-describedby={found ? "client-phone" : undefined}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setResults(null);
            setHasFailed(false);
            if (found) onFound(null);
          }}
          className="min-h-12 min-w-0 flex-1 basis-24 bg-transparent outline-hidden placeholder:text-muted"
        />
        {found && (
          <span id="client-phone" className="text-cap text-muted tabular-nums">
            {found.phone}
          </span>
        )}
      </div>
      <p role="status" className="sr-only">
        {query && results && `${results.length} na lista`}
      </p>
      {query && results && results.length > 0 && (
        <ul className="mt-2 divide-y divide-line rounded-item bg-surface-2">
          {results.map((client) => (
            <li key={client.id}>
              <button
                type="button"
                onClick={() => choose(client)}
                className="flex min-h-12 w-full flex-wrap items-center justify-between gap-x-3 rounded-item px-3.5 py-2 text-left font-bold"
              >
                <span className="min-w-0">{client.name}</span>
                <span className="text-cap font-medium text-muted tabular-nums">
                  {client.phone}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {query && results?.length === 0 && (
        <p className="mt-2 text-sm text-muted">
          Ninguém com esse nome ou telefone.
        </p>
      )}
      <FormError>
        {hasFailed &&
          "Não deu para buscar. Confira a internet e digite de novo."}
      </FormError>
      {!found && (
        <button
          type="button"
          onClick={() => onNew(/\d/.test(text) ? "" : text.trim())}
          className={linkClass}
        >
          {newLabel}
        </button>
      )}
    </div>
  );
}

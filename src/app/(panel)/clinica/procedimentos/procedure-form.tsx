"use client";

import { useState } from "react";
import { procedureSchema } from "@/lib/validation/panel";
import type { EditableCatalog } from "@/server/clinic/catalog";
import {
  createProcedure,
  deleteProcedure,
  setProcedureActive,
  updateProcedure,
} from "../../demo-actions";
import { Field, inputProps } from "../../field";
import { CheckGroup, type CheckOption } from "../check-group";
import { EditForm } from "../edit-form";
import { Notice } from "../notice";
import { OtherActions } from "../other-actions";
import { PriceField, priceText } from "../price-field";
import { useEditForm } from "../use-edit-form";

const LIST = "/clinica/procedimentos";

export function ProcedureForm({
  noun,
  procedure,
  professionals,
  doneBy,
}: {
  /** "procedimento", in the words of the segment. */
  noun: string;
  /** Without it, the form creates one. */
  procedure?: EditableCatalog["procedures"][number];
  /** Only the active ones. */
  professionals: CheckOption[];
  /** Who does it now, also someone inactive, who is not in the list. */
  doneBy: string[];
}) {
  const { form, errors, save, onGone, onInvalid } = useEditForm(LIST);
  const [name, setName] = useState(procedure?.name ?? "");
  const [duration, setDuration] = useState(
    procedure ? String(procedure.durationMin) : "",
  );
  const [price, setPrice] = useState(
    procedure ? priceText(procedure.priceCents) : "",
  );
  // Someone inactive stays in it, and does it again after coming back.
  const [professionalIds, setProfessionalIds] = useState(doneBy);
  const isOffered = professionals.some(({ id }) =>
    professionalIds.includes(id),
  );

  const submit = () =>
    save(
      procedureSchema,
      {
        name,
        durationMin: duration ? Number(duration.replace(",", ".")) : NaN,
        price,
        professionalIds,
      },
      (input) =>
        procedure
          ? updateProcedure(procedure.id, input)
          : createProcedure(input),
      procedure?.id,
    );

  return (
    <EditForm
      {...form}
      title={procedure?.name ?? `Novo ${noun}`}
      onSave={submit}
    >
      <div className="space-y-4">
        {procedure && !procedure.active && (
          <Notice icon="pause">
            Desativado. O agente não oferece este {noun}.
          </Notice>
        )}
        <Field id="name" label="Nome" error={errors.name}>
          <input
            {...inputProps("name", { error: errors.name })}
            autoComplete="off"
            maxLength={60}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <Field
          id="durationMin"
          label="Duração"
          hint="De 5 em 5 minutos, até 480."
          error={errors.durationMin}
        >
          <div className="relative tabular-nums">
            <input
              {...inputProps("durationMin", {
                hint: true,
                error: errors.durationMin,
              })}
              inputMode="numeric"
              autoComplete="off"
              maxLength={5}
              value={duration}
              onChange={(event) =>
                setDuration(event.target.value.replace(/[^\d.,]/g, ""))
              }
            />
            {/* The hint says it to the screen readers. */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-[0.9375rem] font-bold text-muted"
            >
              min
            </span>
          </div>
        </Field>
        <PriceField
          label="Preço"
          value={price}
          error={errors.price}
          onChange={setPrice}
        />
        <CheckGroup
          id="professionalIds"
          legend="Quem faz"
          hint={`Só estas pessoas aparecem nos horários deste ${noun}.`}
          notice={
            !isOffered &&
            `Sem ninguém marcado, o agente não oferece horários deste ${noun}.`
          }
          error={errors.professionalIds}
          options={professionals}
          checked={professionalIds}
          onChange={setProfessionalIds}
        />
        {procedure && (
          <>
            <p className="px-1 text-cap text-muted">
              Mudar a duração vale para horários novos. Agendamentos já marcados
              não mudam.
            </p>
            <OtherActions
              noun={noun}
              name={procedure.name}
              usage={procedure}
              activation={{
                isActive: procedure.active,
                set: (active) => setProcedureActive(procedure.id, active),
                rowText: "O agente para de oferecer.",
                text: `O agente para de oferecer e de agendar ${procedure.name}.`,
              }}
              deleteText="Some da lista e o agente para de oferecer."
              deletedToo={packagesText(procedure.packages)}
              listHref={LIST}
              remove={() => deleteProcedure(procedure.id)}
              onGone={onGone}
              onInvalid={onInvalid}
            />
          </>
        )}
      </div>
    </EditForm>
  );
}

function packagesText(packages: { name: string }[]): string | null {
  const names = packages.map(({ name }) => name);
  if (!names.length) return null;
  return names.length === 1
    ? `O pacote dele também é apagado: ${names[0]}.`
    : `Os ${names.length} pacotes dele também são apagados: ${names.join(", ")}.`;
}

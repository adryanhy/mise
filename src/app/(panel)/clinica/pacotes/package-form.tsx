"use client";

import { useState } from "react";
import { Icon } from "@/components/icon";
import { inputClass } from "@/components/styles";
import { capitalize } from "@/lib/capitalize";
import { packageSchema, priceSchema } from "@/lib/validation/panel";
import type { EditableCatalog } from "@/server/clinic/catalog";
import {
  createPackage,
  deletePackage,
  updatePackage,
} from "../../demo-actions";
import { Field, inputProps } from "../../field";
import { EditForm } from "../edit-form";
import { OtherActions } from "../other-actions";
import { PriceField, priceText } from "../price-field";
import { useEditForm } from "../use-edit-form";
import type { PackageTerms } from "./terms";

const LIST = "/clinica/pacotes";

export function PackageForm({
  terms,
  item,
  procedures,
}: {
  terms: PackageTerms;
  /** Without it, the form creates one. */
  item?: EditableCatalog["packages"][number];
  /** The active ones, and the one that `item` has. */
  procedures: EditableCatalog["procedures"];
}) {
  const { form, errors, save, onGone } = useEditForm(LIST);
  const [name, setName] = useState(item?.name ?? "");
  const [procedureId, setProcedureId] = useState(item?.procedureId ?? "");
  const [sessions, setSessions] = useState(
    item ? String(item.sessionsTotal) : "",
  );
  const [price, setPrice] = useState(item ? priceText(item.priceCents) : "");

  const hasActive = procedures.some(({ active }) => active);
  const values = {
    name,
    procedureId,
    sessionsTotal: sessions ? Number(sessions) : NaN,
    price,
  };
  const chosen = procedures.find(({ id }) => id === procedureId);
  const procedureHint =
    chosen && !chosen.active
      ? `${capitalize(terms.procedure)} desativado. O agente não informa este ${terms.noun}.`
      : hasActive
        ? undefined
        : `Crie ou reative um ${terms.procedure} primeiro.`;
  const total = priceSchema.safeParse(price);
  const count = packageSchema.shape.sessionsTotal.safeParse(
    values.sessionsTotal,
  );

  const submit = () =>
    save(
      packageSchema,
      values,
      (input) => (item ? updatePackage(item.id, input) : createPackage(input)),
      item?.id,
    );

  return (
    <EditForm
      {...form}
      title={item?.name ?? `Novo ${terms.noun}`}
      onSave={submit}
    >
      <div className="space-y-4">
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
          id="procedureId"
          label={capitalize(terms.procedure)}
          hint={procedureHint}
          error={errors.procedureId}
        >
          <div className="relative">
            <select
              {...inputProps("procedureId", {
                hint: !!procedureHint,
                error: errors.procedureId,
              })}
              // In px, so that a long word still fits with large letters.
              className={`${inputClass} appearance-none py-3 pr-[40px] pl-[14px] whitespace-normal aria-disabled:text-muted`}
              // Not `disabled`: the focus must reach it when it has an error.
              aria-disabled={!hasActive || undefined}
              value={procedureId}
              onChange={(event) => setProcedureId(event.target.value)}
            >
              {!item && (
                <option value="">
                  {hasActive
                    ? `Escolha um ${terms.procedure}`
                    : `Nenhum ${terms.procedure} ativo`}
                </option>
              )}
              {procedures.map((procedure) => (
                <option
                  key={procedure.id}
                  value={procedure.id}
                  disabled={!procedure.active}
                >
                  {procedure.name}
                  {!procedure.active && " · desativado"}
                </option>
              ))}
            </select>
            <Icon
              name="chevron"
              className="pointer-events-none absolute top-1/2 right-[14px] size-[18px] -translate-y-1/2 rotate-90 text-muted"
            />
          </div>
        </Field>
        <Field
          id="sessionsTotal"
          label={capitalize(terms.sessions)}
          hint="De 2 a 50."
          error={errors.sessionsTotal}
        >
          <input
            {...inputProps("sessionsTotal", {
              hint: true,
              error: errors.sessionsTotal,
            })}
            inputMode="numeric"
            autoComplete="off"
            maxLength={3}
            value={sessions}
            onChange={(event) =>
              setSessions(event.target.value.replace(/\D/g, ""))
            }
          />
        </Field>
        <PriceField
          label="Preço total"
          value={price}
          error={errors.price}
          onChange={setPrice}
        >
          {total.success && count.success && (
            <p className="mt-1.5 text-sm text-muted">
              <b className="text-ink">
                {priceText(Math.round(total.data / count.data))} por{" "}
                {terms.session}
              </b>
              {chosen && ` · avulso ${priceText(chosen.priceCents)}`}
            </p>
          )}
        </PriceField>
        <p className="px-1 text-cap text-muted">
          O agente informa preço e {terms.sessions}. Ele não vende nem controla
          as {terms.sessions}.
        </p>
        {item && (
          <OtherActions
            noun={terms.noun}
            name={item.name}
            deleteText={`O agente para de informar este ${terms.noun}.`}
            listHref={LIST}
            remove={() => deletePackage(item.id)}
            onGone={onGone}
          />
        )}
      </div>
    </EditForm>
  );
}

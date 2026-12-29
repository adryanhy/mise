"use client";

import { useState } from "react";
import { capitalize } from "@/lib/capitalize";
import { NO_PROCEDURE, professionalSchema } from "@/lib/validation/panel";
import type { EditableCatalog } from "@/server/clinic/catalog";
import {
  createProfessional,
  deleteProfessional,
  setProfessionalActive,
  updateProfessional,
} from "../../demo-actions";
import { Field, inputProps } from "../../field";
import { CheckGroup } from "../check-group";
import { EditForm } from "../edit-form";
import { Notice } from "../notice";
import { OtherActions } from "../other-actions";
import { priceText } from "../price-field";
import { useEditForm } from "../use-edit-form";

const LIST = "/clinica/profissionais";

export function ProfessionalForm({
  noun,
  procedureTerms,
  professional,
  procedures,
  pairs,
}: {
  /** "profissional", in the words of the segment. The same for the others. */
  noun: string;
  procedureTerms: { one: string; many: string };
  /** Without it, the form creates one. */
  professional?: EditableCatalog["professionals"][number];
  /** Only the active ones. */
  procedures: EditableCatalog["procedures"];
  /** Of this person, also with an inactive procedure, which is not in the list. */
  pairs: EditableCatalog["pairs"];
}) {
  const { form, errors, save, onGone, onInvalid } = useEditForm(LIST);
  const [name, setName] = useState(professional?.name ?? "");
  const [roleLabel, setRoleLabel] = useState(professional?.roleLabel ?? "");
  // An inactive procedure stays in it, and is offered again after coming back.
  const [procedureIds, setProcedureIds] = useState(() =>
    pairs.filter(({ active }) => active).map(({ procedureId }) => procedureId),
  );
  const isActive = professional?.active ?? true;

  // Someone active needs one that is on the screen, when there is any.
  const schema = professionalSchema.extend({
    procedureIds: professionalSchema.shape.procedureIds.refine(
      (ids) =>
        !isActive ||
        (procedures.length
          ? procedures.some(({ id }) => ids.includes(id))
          : ids.length > 0),
      NO_PROCEDURE,
    ),
  });
  const submit = () =>
    save(
      schema,
      { name, roleLabel, procedureIds },
      (input) =>
        professional
          ? updateProfessional(professional.id, input)
          : createProfessional(input),
      professional?.id,
    );

  return (
    <EditForm
      {...form}
      title={professional?.name ?? `Novo ${noun}`}
      onSave={submit}
    >
      <div className="space-y-4">
        {!isActive && (
          <Notice icon="pause">
            Desativado. O agente não oferece horários com esta pessoa.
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
          id="roleLabel"
          label="Função"
          hint="Opcional. Ex.: Esteticista"
          error={errors.roleLabel}
        >
          <input
            {...inputProps("roleLabel", {
              hint: true,
              error: errors.roleLabel,
            })}
            autoComplete="off"
            value={roleLabel}
            onChange={(event) => setRoleLabel(event.target.value)}
          />
        </Field>
        <CheckGroup
          id="procedureIds"
          legend={`${capitalize(procedureTerms.many)} que faz`}
          hint="Marque pelo menos 1."
          notice={
            !procedures.length &&
            `Nenhum ${procedureTerms.one} ativo. Crie ou reative um primeiro.`
          }
          error={errors.procedureIds}
          options={procedures.map((item) => ({
            id: item.id,
            name: item.name,
            detail: `${item.durationMin} min · ${priceText(item.priceCents)}`,
            futureAppointments:
              pairs.find(({ procedureId }) => procedureId === item.id)
                ?.futureAppointments ?? 0,
          }))}
          checked={procedureIds}
          onChange={setProcedureIds}
        />
        {professional && (
          <OtherActions
            noun={noun}
            name={professional.name}
            usage={professional}
            activation={{
              isActive,
              set: (active) => setProfessionalActive(professional.id, active),
              rowText: "O agente para de oferecer horários com ela ou ele.",
              text: `O agente para de oferecer horários com ${professional.name}.`,
            }}
            deleteText={`Some da lista e o agente para de oferecer horários com ${professional.name}.`}
            listHref={LIST}
            remove={() => deleteProfessional(professional.id)}
            onGone={onGone}
            onInvalid={(fields) =>
              onInvalid(
                fields.procedureIds
                  ? {
                      procedureIds: `Marque pelo menos 1 ${procedureTerms.one} e salve antes de reativar.`,
                    }
                  : fields,
              )
            }
          />
        )}
      </div>
    </EditForm>
  );
}

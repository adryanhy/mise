"use client";

import { useState } from "react";
import { addressSchema } from "@/lib/validation/panel";
import type { Clinic } from "@/server/clinic/catalog";
import { updateAddress } from "../../demo-actions";
import { Field, inputProps } from "../../field";
import { EditForm } from "../edit-form";
import { useEditForm } from "../use-edit-form";

const FIELDS = [
  { id: "addressLine", label: "Rua e número", hint: undefined, max: 120 },
  { id: "addressDistrict", label: "Bairro", hint: "Opcional", max: 60 },
  {
    id: "addressReference",
    label: "Referência",
    hint: "Opcional. Ex.: em frente à praça",
    max: 120,
  },
] as const;

export function AddressForm({
  clinic,
}: {
  clinic: Pick<Clinic, (typeof FIELDS)[number]["id"]>;
}) {
  const { form, errors, save } = useEditForm("/clinica");
  const [values, setValues] = useState({
    addressLine: clinic.addressLine ?? "",
    addressDistrict: clinic.addressDistrict ?? "",
    addressReference: clinic.addressReference ?? "",
  });

  return (
    <EditForm
      {...form}
      title="Endereço"
      onSave={() => save(addressSchema, values, updateAddress, "endereco")}
    >
      <div className="space-y-4">
        {FIELDS.map(({ id, label, hint, max }) => (
          <Field key={id} id={id} label={label} hint={hint} error={errors[id]}>
            <input
              {...inputProps(id, { hint: Boolean(hint), error: errors[id] })}
              autoComplete="off"
              maxLength={max}
              value={values[id]}
              onChange={(event) =>
                setValues({ ...values, [id]: event.target.value })
              }
            />
          </Field>
        ))}
        <p className="px-1 text-cap text-muted">
          O agente usa este endereço quando perguntam como chegar.
        </p>
      </div>
    </EditForm>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { labelClass } from "@/components/styles";
import { useToast } from "@/components/toast";
import { formatCents, parseCents } from "@/lib/money";
import { priceSchema } from "@/lib/validation/panel";
import type { Procedure } from "@/server/clinic/catalog";
import { updatePrice } from "../../../demo-actions";
import { Field, inputProps } from "../../../field";
import { EditForm, NOT_SAVED, SAVED } from "../../edit-form";
import { savedHref } from "../../saved-row";

const LIST = "/clinica/procedimentos";
const priceText = (cents: number) => `R$ ${formatCents(cents)}`;

export function PriceEditor({ procedure }: { procedure: Procedure }) {
  const router = useRouter();
  const showToast = useToast();
  const [price, setPrice] = useState(priceText(procedure.priceCents));
  const [problem, setProblem] = useState<"price" | "save" | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const priceError =
    problem === "price"
      ? "Digite um preço de R$ 0,01 a R$ 100.000,00."
      : undefined;

  function refusePrice() {
    setProblem("price");
    input.current?.focus();
  }

  async function save() {
    if (!priceSchema.safeParse(price).success) return refusePrice();
    setProblem(null);
    setIsSaving(true);
    const result = await updatePrice(procedure.id, price).catch(() => null);
    if (result?.ok) {
      showToast(SAVED);
      // The way back does not go through this screen again.
      router.replace(savedHref(LIST, procedure.id));
      return;
    }
    setIsSaving(false);
    if (result?.error === "INVALID") refusePrice();
    else setProblem("save");
  }

  return (
    <EditForm
      title={procedure.name}
      backHref={LIST}
      isSaving={isSaving}
      error={problem === "save" && NOT_SAVED}
      onSave={save}
    >
      <div className="space-y-4 tabular-nums">
        <Field id="price" label="Preço" error={priceError}>
          <input
            {...inputProps("price", { error: priceError })}
            ref={input}
            inputMode="decimal"
            autoComplete="off"
            maxLength={30}
            value={price}
            onChange={(event) =>
              setPrice(event.target.value.replace(/[^\dR$.,\s]/g, ""))
            }
            // "190" becomes "R$ 190,00". While typing, the cursor stays.
            onBlur={() => {
              const cents = parseCents(price);
              if (cents !== null) setPrice(priceText(cents));
            }}
          />
        </Field>
        <div>
          <p className={labelClass}>Duração</p>
          <p className="flex min-h-13 flex-wrap items-center gap-x-3 rounded-input border-[1.5px] border-line bg-surface-2 px-3.5">
            {procedure.durationMin} min
            <span className="ml-auto text-cap font-bold text-muted">
              Só leitura
            </span>
          </p>
        </div>
        <p className="text-cap text-muted">
          Na demo, só preço e horários mudam. O agente usa o novo preço assim
          que você salvar.
        </p>
      </div>
    </EditForm>
  );
}

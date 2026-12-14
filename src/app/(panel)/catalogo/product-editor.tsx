"use client";

import Link from "next/link";
import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
  type SubmitEvent,
} from "react";
import {
  createProductSchema,
  MAX_VARIANTS,
  updateProductSchema,
} from "@/lib/validation/product";
import {
  EMPTY_VARIANT,
  readProductForm,
  toProductFormErrors,
  toProductInput,
  type ProductForm,
  type ProductFormErrors,
  type VariantForm,
} from "@/lib/validation/product-form";
import { Field, inputProps } from "../field";
import { saveProduct } from "./actions";
import { primaryClass, secondaryClass } from "./styles";

type Row = { key: number; initial: VariantForm; isNew?: boolean };

export function ProductEditor({ current }: { current: ProductForm }) {
  const [state, formAction, isPending] = useActionState(saveProduct, null);
  // Without JavaScript, the page comes back with what the user typed.
  const values = state?.values ?? current;
  // What the user types stays in the inputs. Here is only which rows exist.
  const [rows, setRows] = useState<Row[]>(() =>
    values.variants.map((initial, key) => ({ key, initial })),
  );
  // Problems found before sending. They replace the answer of the server.
  const [localErrors, setLocalErrors] = useState<ProductFormErrors | null>(
    null,
  );
  const form = useRef<HTMLFormElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  // A double click can arrive before React disables the button.
  const isSending = useRef(false);
  // Removing a price also changes the errors, but it must not move the focus.
  const shouldFocusError = useRef(true);

  const errors =
    localErrors ?? (state?.status === "invalid" ? state.errors : {});
  const hasErrors = Object.keys(errors).length > 0;

  useEffect(() => {
    isSending.current = false;
  }, [state]);

  useEffect(() => {
    if (!hasErrors || !shouldFocusError.current) return;
    shouldFocusError.current = false;
    form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [hasErrors, localErrors, state]);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    // React clears the form after an action that it starts by itself.
    event.preventDefault();
    if (isSending.current) return;
    const formData = new FormData(event.currentTarget);
    const typed = readProductForm(formData);
    const result = (
      typed.id ? updateProductSchema : createProductSchema
    ).safeParse(toProductInput(typed));

    shouldFocusError.current = true;
    if (!result.success) {
      setLocalErrors(toProductFormErrors(result.error.issues));
      return;
    }
    isSending.current = true;
    setLocalErrors(null);
    startTransition(() => formAction(formData));
  }

  function addRow() {
    setRows((before) => [
      ...before,
      {
        key: Math.max(...before.map(({ key }) => key)) + 1,
        initial: EMPTY_VARIANT,
        isNew: true,
      },
    ]);
  }

  function removeRow(removed: number) {
    setRows((before) => before.filter(({ key }) => key !== removed));
    // The errors of the prices are by position, and the positions changed.
    setLocalErrors(
      Object.fromEntries(
        Object.entries(errors).filter(([key]) => !key.startsWith("variants.")),
      ),
    );
    addButton.current?.focus();
  }

  const input = (
    name: "name" | "description" | "leadDays" | "agendaWeight",
    hint?: "hint",
  ) => ({
    ...inputProps(name, { hint: hint !== undefined, error: errors[name] }),
    name,
    defaultValue: values[name],
    autoComplete: "off",
  });
  const hasVariations = rows.length > 1;
  const isFull = rows.length >= MAX_VARIANTS;

  return (
    <form
      ref={form}
      action={formAction}
      onSubmit={submit}
      noValidate
      className="mt-6 space-y-5"
    >
      <input type="hidden" name="id" value={values.id} />
      <input type="hidden" name="updatedAt" value={values.updatedAt} />
      <Field id="name" label="Nome do produto" error={errors.name}>
        <input {...input("name")} required />
      </Field>
      <Field
        id="description"
        label="Descrição (opcional)"
        error={errors.description}
      >
        <textarea {...input("description")} rows={3} />
      </Field>
      <Field
        id="leadDays"
        label="Antecedência (dias)"
        hint="Com quantos dias antes o cliente precisa pedir. Com 0, aceita para o mesmo dia."
        error={errors.leadDays}
      >
        <input {...input("leadDays", "hint")} inputMode="numeric" required />
      </Field>
      <Field
        id="agendaWeight"
        label="Peso na agenda"
        hint="Quantas vagas do dia cada unidade deste produto ocupa"
        error={errors.agendaWeight}
      >
        <input
          {...input("agendaWeight", "hint")}
          inputMode="numeric"
          required
        />
      </Field>
      <label className="flex items-center gap-3 py-2 text-base">
        <input
          type="checkbox"
          name="allowsDelivery"
          defaultChecked={values.allowsDelivery}
          className="size-6 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
        />
        Aceita entrega
      </label>

      <section aria-labelledby="prices" className="space-y-4">
        <div>
          <h2 id="prices" className="text-lg font-semibold">
            Preço e variações
          </h2>
          <p className="mt-1 text-sm text-neutral-700">
            Adicione uma variação para cada tamanho ou sabor com preço próprio.
          </p>
        </div>
        {rows.map(({ key, initial, isNew }, index) => {
          const number = index + 1;
          const nameError = errors[`variants.${index}.name`];
          const priceError = errors[`variants.${index}.price`];
          return (
            <fieldset
              key={key}
              className="space-y-3 rounded-lg border border-neutral-300 p-4"
            >
              <legend className="px-1 text-sm font-medium">
                {hasVariations ? `Variação ${number}` : "Preço"}
              </legend>
              <input type="hidden" name="variantId" value={initial.id} />
              <Field
                id={`variant-${key}-name`}
                label={
                  hasVariations
                    ? "Nome da variação"
                    : "Nome da variação (opcional)"
                }
                error={nameError}
              >
                <input
                  {...inputProps(`variant-${key}-name`, { error: nameError })}
                  name="variantName"
                  defaultValue={initial.name}
                  autoComplete="off"
                  autoFocus={isNew}
                  required={hasVariations}
                />
              </Field>
              <Field
                id={`variant-${key}-price`}
                label="Preço (R$)"
                error={priceError}
              >
                <input
                  {...inputProps(`variant-${key}-price`, { error: priceError })}
                  name="variantPrice"
                  defaultValue={initial.price}
                  inputMode="decimal"
                  autoComplete="off"
                  required
                />
              </Field>
              {hasVariations && (
                <button
                  type="button"
                  aria-label={`Remover variação ${number}`}
                  onClick={() => removeRow(key)}
                  className={secondaryClass}
                >
                  Remover
                </button>
              )}
            </fieldset>
          );
        })}
        {/* Not `disabled`, which would refuse the focus after a removal. */}
        <button
          ref={addButton}
          type="button"
          aria-disabled={isFull}
          onClick={isFull ? undefined : addRow}
          className={`w-full ${secondaryClass}`}
        >
          Adicionar variação
        </button>
        {isFull && (
          <p role="status" className="text-sm text-neutral-700">
            Este produto chegou ao limite de {MAX_VARIANTS} variações.
          </p>
        )}
      </section>

      <div role="alert" className="text-sm font-medium text-red-700">
        {isPending ? null : hasErrors ? (
          <p>Nada foi salvo. {errors.form ?? "Corrija os campos indicados."}</p>
        ) : state?.status === "conflict" ? (
          <p>
            Nada foi salvo. Há uma versão mais nova deste produto.{" "}
            {/* A full load, so that the form starts again. */}
            <a href={`/catalogo/${current.id}`} className="underline">
              Carregar a versão nova
            </a>
          </p>
        ) : null}
      </div>
      <button type="submit" disabled={isPending} className={primaryClass}>
        {isPending ? "Salvando..." : "Salvar"}
      </button>
      <Link href="/catalogo" className="block py-3 text-center underline">
        Voltar ao catálogo
      </Link>
    </form>
  );
}

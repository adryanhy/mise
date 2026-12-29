"use client";

import type { ReactNode } from "react";
import { formatCents, parseCents } from "@/lib/money";
import { Field, inputProps } from "../field";

export const priceText = (cents: number) => `R$ ${formatCents(cents)}`;

/** The text goes to the server as it is: `priceSchema` reads it there. */
export function PriceField({
  label,
  value,
  error,
  onChange,
  children,
}: {
  label: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
  /** Something to compare the price with, below it. */
  children?: ReactNode;
}) {
  return (
    <div className="tabular-nums">
      <Field id="price" label={label} error={error}>
        <input
          {...inputProps("price", { error })}
          inputMode="decimal"
          autoComplete="off"
          placeholder="R$ 0,00"
          maxLength={30}
          value={value}
          onChange={(event) =>
            onChange(event.target.value.replace(/[^\dR$.,\s]/g, ""))
          }
          // "190" becomes "R$ 190,00". While typing, the cursor stays.
          onBlur={() => {
            const cents = parseCents(value);
            if (cents !== null) onChange(priceText(cents));
          }}
        />
      </Field>
      {children}
    </div>
  );
}

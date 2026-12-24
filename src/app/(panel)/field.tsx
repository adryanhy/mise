import type { ReactNode } from "react";
import { inputClass, labelClass } from "@/components/styles";

/** Connects an input to the hint and to the error that `Field` shows. */
export const inputProps = (
  id: string,
  { hint, error }: { hint?: boolean; error?: string } = {},
) => ({
  id,
  "aria-invalid": error ? true : undefined,
  "aria-describedby":
    [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") ||
    undefined,
  className: inputClass,
});

export function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-sm text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p
          id={`${id}-error`}
          className="mt-1 text-sm font-semibold text-miss-ink"
        >
          {error}
        </p>
      )}
    </div>
  );
}

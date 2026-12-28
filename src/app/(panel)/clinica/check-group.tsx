"use client";

import { Icon } from "@/components/icon";
import { labelClass } from "@/components/styles";
import { groupClass, rowClass } from "./list";
import { futureText, Notice } from "./notice";

export type CheckOption = {
  id: string;
  name: string;
  detail: string;
  /** With this item. They stay when the row is not marked anymore. */
  futureAppointments: number;
};

/** Marks several items of a list. The whole row is the target. */
export function CheckGroup({
  id,
  legend,
  hint,
  notice,
  error,
  options,
  checked,
  onChange,
}: {
  id: string;
  legend: string;
  hint: string;
  notice?: string | false;
  error?: string;
  options: CheckOption[];
  checked: string[];
  onChange: (checked: string[]) => void;
}) {
  return (
    <fieldset
      // Without a checkbox, the error has only the group to focus.
      tabIndex={-1}
      data-invalid={(error && options.length === 0) || undefined}
      className="min-w-0 wrap-break-word outline-hidden"
      aria-describedby={error ? `${id}-hint ${id}-error` : `${id}-hint`}
    >
      <legend className={labelClass}>{legend}</legend>
      <p id={`${id}-hint`} className="-mt-0.5 mb-2 text-cap text-muted">
        {hint}
      </p>
      {/* Always on the page, so that screen readers read a new notice. */}
      <div role="status">
        {notice && (
          <Notice icon="info" className="mb-2.5">
            {notice}
          </Notice>
        )}
      </div>
      {options.length > 0 && (
        <div
          className={`${groupClass} ${error ? "outline-2 -outline-offset-2 outline-miss-ink" : ""}`}
        >
          {options.map((option) => {
            const isChecked = checked.includes(option.id);
            const kept = isChecked
              ? null
              : futureText(option.futureAppointments);
            const part = (name: string) => `${id}-${option.id}-${name}`;
            return (
              <label
                key={option.id}
                className={`${rowClass} cursor-pointer has-focus-visible:rounded-block has-focus-visible:outline-2 has-focus-visible:-outline-offset-4 has-focus-visible:outline-brand-ink`}
              >
                <span className="grid flex-none *:col-start-1 *:row-start-1">
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() =>
                      onChange(
                        isChecked
                          ? checked.filter((other) => other !== option.id)
                          : [...checked, option.id],
                      )
                    }
                    aria-labelledby={part("name")}
                    aria-describedby={`${part("detail")} ${part("kept")}`}
                    aria-invalid={error ? true : undefined}
                    className="peer size-[24px] cursor-pointer appearance-none rounded-[7px] border-2 border-field-line bg-surface checked:border-brand checked:bg-brand focus-visible:outline-hidden"
                  />
                  <span className="pointer-events-none hidden place-items-center text-on-brand peer-checked:grid">
                    <Icon name="check" className="size-4" />
                  </span>
                </span>
                <span className="min-w-0">
                  <span
                    id={part("name")}
                    className="block text-[length:min(1rem,8vw)] font-bold"
                  >
                    {option.name}
                  </span>
                  <span
                    id={part("detail")}
                    className="block text-cap text-muted tabular-nums"
                  >
                    {option.detail}
                  </span>
                  <span
                    id={part("kept")}
                    className="block text-cap font-bold text-pend-ink"
                  >
                    {kept}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      )}
      {error && (
        <p
          id={`${id}-error`}
          className="mt-1 text-sm font-semibold text-miss-ink"
        >
          {error}
        </p>
      )}
    </fieldset>
  );
}

"use client";

import { useSyncExternalStore } from "react";
import {
  currentTheme,
  saveTheme,
  subscribeToTheme,
  THEMES,
  type Theme,
} from "@/lib/theme";

const LABELS: Record<Theme, string> = {
  auto: "Automático",
  light: "Claro",
  dark: "Escuro",
};

/** The choice stays in this browser: it is of the device, not of the account. */
export function ThemeChoice() {
  const chosen = useSyncExternalStore<Theme | null>(
    subscribeToTheme,
    currentTheme,
    // The server does not know the choice, so no option is marked.
    () => null,
  );

  return (
    <fieldset>
      <legend className="mb-2 text-sm font-extrabold">Aparência</legend>
      {/* One per line when the letters of the browser are large. */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(6rem,1fr))] gap-1.5">
        {THEMES.map((theme) => (
          <label
            key={theme}
            className="grid min-h-12 cursor-pointer place-items-center rounded-input border-[1.5px] border-field-line px-1 text-center text-[0.9375rem] font-bold has-checked:border-2 has-checked:border-brand has-checked:bg-brand-soft has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--focus)"
          >
            <input
              type="radio"
              name="aparencia"
              value={theme}
              checked={chosen === theme}
              onChange={() => saveTheme(theme)}
              className="sr-only"
            />
            {LABELS[theme]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

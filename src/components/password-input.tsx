"use client";

import { useState, type ComponentProps } from "react";
import { inputClass } from "./styles";

export function PasswordInput(
  props: Omit<ComponentProps<"input">, "type" | "className">,
) {
  const [isVisible, setIsVisible] = useState(false);

  return (
    <div className="relative">
      <input
        {...props}
        type={isVisible ? "text" : "password"}
        autoCapitalize="none"
        spellCheck={false}
        className={`${inputClass} pr-24`}
      />
      <button
        type="button"
        onClick={() => setIsVisible(!isVisible)}
        className="absolute inset-y-1 right-1 min-w-11 rounded-xl px-2.5 text-sm font-bold text-brand-ink"
      >
        {isVisible ? "Ocultar" : "Mostrar"}
        <span className="sr-only"> senha</span>
      </button>
    </div>
  );
}

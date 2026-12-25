"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { Icon, type IconName } from "./icon";

const TOAST_MS = 5000;

type Toast = {
  text: string;
  icon?: IconName;
  /** Such as "Desfazer" or "Ver". */
  action?: { label: string; onPress: () => void };
};

const ToastContext = createContext<(toast: Toast) => void>(() => {
  throw new Error("useToast needs a ToastProvider");
});

/** Gives the function that shows a message. A new one replaces the old one. */
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  // Nobody loses the button while they are reaching for it.
  const [isHeld, setIsHeld] = useState(false);

  useEffect(() => {
    if (!toast || isHeld) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast, isHeld]);

  function press(onPress: () => void) {
    setToast(null);
    // The button is gone before it can lose the focus.
    setIsHeld(false);
    onPress();
  }

  return (
    <ToastContext value={setToast}>
      {children}
      <div
        role="status"
        className="pointer-events-none fixed inset-x-4 bottom-23 z-20 md:right-6 md:bottom-6 md:left-auto md:w-110"
      >
        {toast && (
          <div
            onPointerEnter={() => setIsHeld(true)}
            onPointerLeave={() => setIsHeld(false)}
            onFocus={() => setIsHeld(true)}
            onBlur={() => setIsHeld(false)}
            className="pointer-events-auto flex min-h-13 flex-wrap items-center gap-x-2.5 rounded-2xl bg-inverse py-1 pr-2 pl-4 text-sm font-semibold text-on-inverse"
          >
            {toast.icon && <Icon name={toast.icon} className="size-4.5" />}
            {/* With very large letters, the button goes below the text. */}
            <span className="min-w-0 flex-[1_1_5rem] py-2">{toast.text}</span>
            {toast.action && (
              <button
                type="button"
                onClick={() => press(toast.action!.onPress)}
                className="ml-auto min-h-11 flex-none px-3 font-bold underline underline-offset-3 focus-visible:outline-on-inverse"
              >
                {toast.action.label}
              </button>
            )}
          </div>
        )}
      </div>
    </ToastContext>
  );
}

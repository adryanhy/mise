import type { ReactNode } from "react";
import { Icon } from "./icon";

/** Stays on the page without a message, so that screen readers read a new one. */
export function FormError({
  id,
  children,
}: {
  id?: string;
  children: ReactNode;
}) {
  return (
    <div id={id} role="alert">
      {children && (
        <div className="mt-2 flex gap-1.5 text-sm font-semibold text-miss-ink">
          <Icon name="alert" className="mt-0.5 size-4" />
          <div className="min-w-0">{children}</div>
        </div>
      )}
    </div>
  );
}

import type { ReactNode } from "react";

/** The place of something that is loading. Give it the real size. */
export function Skeleton({ className }: { className: string }) {
  return (
    <div
      className={`rounded-[10px] bg-surface-2 motion-safe:animate-pulse ${className}`}
    />
  );
}

/** `label` is what screen readers say, such as "Carregando a agenda". */
export function Loading({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div aria-busy="true">
      <p role="status" className="sr-only">
        {label}
      </p>
      <div aria-hidden="true">{children}</div>
    </div>
  );
}

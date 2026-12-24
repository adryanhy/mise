import type { ReactNode } from "react";
import { Brand } from "@/components/brand";
import { displayClass } from "@/components/styles";

/** The frame of the pages of who is not signed in. */
export function AuthScreen({
  title,
  text,
  footer,
  children,
}: {
  title: string;
  text?: string;
  footer?: string;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-6 py-7">
      <Brand />
      <h1 className={`mt-14 ${displayClass}`}>{title}</h1>
      {text && <p className="mt-3 text-muted">{text}</p>}
      <div className="mt-7 mb-10">{children}</div>
      {footer && (
        <p className="mt-auto text-center text-sm text-muted">{footer}</p>
      )}
    </main>
  );
}

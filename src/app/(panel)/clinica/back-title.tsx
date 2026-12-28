import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "@/components/icon";
import { subtitleClass } from "@/components/styles";

/** The top of a screen that opens from "Clínica". */
export function BackTitle({
  href,
  title,
  action,
}: {
  href: string;
  title: string;
  /** One small button. With very large letters, it goes below the title. */
  action?: ReactNode;
}) {
  return (
    <div className="-ml-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <div className="flex min-w-0 flex-[1_1_12rem] items-center gap-1">
        <Link
          href={href}
          aria-label="Voltar"
          className="grid size-[44px] flex-none place-items-center rounded-full"
        >
          <Icon name="back" className="size-5.5" />
        </Link>
        {/* The limit keeps a long word whole when the letters are very large. */}
        <h1
          className={`min-w-0 ${subtitleClass} text-[length:min(1.625rem,8vw)]!`}
        >
          {title}
        </h1>
      </div>
      {action}
    </div>
  );
}

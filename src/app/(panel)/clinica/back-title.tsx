import Link from "next/link";
import { Icon } from "@/components/icon";
import { subtitleClass } from "@/components/styles";

/** The top of a screen that opens from "Clínica". */
export function BackTitle({ href, title }: { href: string; title: string }) {
  return (
    <div className="-ml-3 flex items-center gap-1">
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
  );
}

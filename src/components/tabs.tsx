"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Icon, type IconName } from "./icon";

type Tab = { href: string; label: string; icon: IconName; paths: string[] };

const isInside = (path: string, parent: string) =>
  path === parent || path.startsWith(`${parent}/`);

/**
 * The navigation of the panel: a floating bar on the phone and a group at the
 * top on a larger screen. The space of the bar is in px, to leave room for
 * large letters. `waiting` is how many conversations need the reception.
 */
export function Tabs({
  clinicLabel,
  waiting = 0,
}: {
  clinicLabel: string;
  waiting?: number;
}) {
  const pathname = usePathname();
  const isInTalk = useSearchParams().has("conversa");
  const tabs: Tab[] = [
    { href: "/", label: "Agenda", icon: "calendar", paths: ["/agendar"] },
    {
      href: "/conversas",
      label: "Conversas",
      icon: "chat",
      paths: ["/conversas"],
    },
    {
      href: "/clinica",
      label: clinicLabel,
      icon: "clinic",
      paths: ["/clinica", "/configuracoes"],
    },
  ];

  return (
    <nav
      aria-label="Painel"
      className={`${
        // On the phone, the forms and the open conversation use this place.
        pathname === "/agendar" ||
        pathname.startsWith("/clinica/") ||
        (pathname === "/conversas" && isInTalk)
          ? "max-md:hidden "
          : ""
      }fixed inset-x-[14px] bottom-(--tabbar-offset) z-10 flex min-h-(--h-tabbar) rounded-bar bg-bar p-[6px] shadow-bar md:static md:min-h-0 md:gap-1 md:rounded-2xl md:bg-surface-2 md:p-1 md:shadow-none`}
    >
      {tabs.map(({ href, label, icon, paths }) => {
        const isActive =
          pathname === href || paths.some((path) => isInside(pathname, path));
        return (
          <Link
            key={href}
            href={href}
            aria-current={
              isActive ? (pathname === href ? "page" : "true") : undefined
            }
            className={`relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl text-[length:min(0.6875rem,5.5vw)] font-bold max-md:focus-visible:outline-bar-active md:min-h-11 md:flex-none md:flex-row md:gap-2 md:rounded-xl md:px-4 md:text-sm ${
              isActive
                ? "bg-bar-active text-bar-active-ink md:bg-inverse md:text-on-inverse"
                : "text-bar-ink md:text-muted"
            }`}
          >
            <Icon name={icon} className="size-5.5 md:size-4.5" />
            {label}
            {/* The number goes up as the letters grow, away from the label. */}
            {href === "/conversas" && waiting > 0 && (
              <span className="absolute top-[calc(8px-0.25rem)] left-[calc(50%+6px)] grid min-h-4.5 min-w-4.5 place-items-center rounded-full bg-brand px-1 text-[0.6875rem] font-extrabold text-on-brand tabular-nums md:static md:min-h-5 md:min-w-5">
                {waiting}
                <span className="sr-only"> para você</span>
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

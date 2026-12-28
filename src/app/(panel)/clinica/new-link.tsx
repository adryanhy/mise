import Link from "next/link";
import { Icon } from "@/components/icon";
import { buttonClass } from "@/components/styles";

/** Opens the form of a new item. `label` says of what, such as "Novo pacote". */
export function NewLink({
  href,
  label,
  isSmall = false,
}: {
  href: string;
  label: string;
  /** Next to the title of a list. The large one is for an empty list. */
  isSmall?: boolean;
}) {
  return (
    <Link
      href={href}
      aria-label={label}
      className={
        isSmall
          ? `ml-3 gap-1.5 ${buttonClass.small}`
          : // At 200%, the icon goes above a word as long as "profissional".
            `flex-wrap px-[16px]! ${buttonClass.primary}`
      }
    >
      <Icon name="plus" className={isSmall ? "size-4" : "size-4.5"} />
      {isSmall ? "Novo" : label}
    </Link>
  );
}

import { initials } from "@/lib/talk-text";

export function Avatar({ name }: { name: string }) {
  return (
    <span
      aria-hidden="true"
      className="grid size-11 flex-none place-items-center rounded-full bg-surface-2 text-sm font-extrabold"
    >
      {initials(name)}
    </span>
  );
}

import { Icon } from "./icon";

export function Brand() {
  return (
    <span className="flex items-center gap-2 font-display text-[1.375rem] font-extrabold tracking-[-0.03em]">
      <span className="grid size-8 flex-none place-items-center rounded-[10px] bg-brand text-on-brand">
        <Icon name="logo" className="size-4.5" />
      </span>
      Mise
    </span>
  );
}

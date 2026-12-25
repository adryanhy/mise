import type { ReactNode } from "react";

/** Side by side, and each one scrolls alone. */
export function Columns({
  list,
  children,
}: {
  list: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex h-full">
      {/* The limit leaves room for the conversation with large letters. */}
      <div className="relative w-77.5 max-w-[30vw] flex-none overflow-y-auto border-r border-line px-3.5 py-4.5">
        {list}
      </div>
      <div className="relative min-w-0 flex-1 overflow-y-auto px-5.5 py-4.5">
        {children}
      </div>
    </div>
  );
}

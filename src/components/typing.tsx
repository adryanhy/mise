/** Three dots, which stay still when the system asks for less motion. */
export function Typing({
  label,
  className = "",
}: {
  label: string;
  className?: string;
}) {
  return (
    <div
      className={`flex gap-1.25 rounded-item border border-line bg-surface px-3.5 py-3 ${className}`}
    >
      <span className="sr-only">{label}</span>
      {[
        "",
        "opacity-70 [animation-delay:200ms]",
        "opacity-45 [animation-delay:400ms]",
      ].map((dot) => (
        <span
          key={dot}
          aria-hidden="true"
          className={`size-2 rounded-full bg-muted motion-safe:animate-pulse ${dot}`}
        />
      ))}
    </div>
  );
}

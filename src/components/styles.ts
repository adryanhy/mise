// Classes of the elements that need no component of their own.

const button =
  "inline-flex min-h-13 items-center justify-center gap-2 rounded-input px-4.5 py-2 text-center font-extrabold disabled:opacity-60";

export const buttonClass = {
  /** One in each screen. */
  primary: `${button} bg-brand text-on-brand`,
  outline: `${button} border-2 border-ink text-ink`,
  soft: `${button} bg-surface-2 text-ink`,
  danger: `${button} bg-danger text-on-danger`,
};

export const linkClass =
  "flex min-h-11 items-center justify-center px-2 text-center font-bold text-brand-ink";

export const inputClass =
  "block min-h-13 w-full rounded-input border-[1.5px] border-field-line bg-surface px-3.5 text-ink focus-visible:border-2 focus-visible:border-brand-ink focus-visible:ring-4 focus-visible:ring-focus-ring focus-visible:outline-hidden aria-invalid:border-2 aria-invalid:border-miss-ink";

export const labelClass = "mb-1.5 block text-sm font-bold";

const display = "font-display font-extrabold tracking-display";
export const displayClass = `${display} text-display leading-[0.95]`;
export const titleClass = `${display} text-title leading-none`;
export const subtitleClass =
  "font-display text-[1.625rem] leading-[1.05] font-extrabold tracking-[-0.03em]";

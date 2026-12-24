export const THEMES = ["auto", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

export const THEME_KEY = "mise-aparencia";

/**
 * Runs in the <head>, before the first paint: otherwise a page with a chosen
 * theme would flash in the other one. It has only constants of this file.
 */
export const THEME_SCRIPT = `try{var t=localStorage.getItem("${THEME_KEY}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

const listeners = new Set<() => void>();

/** Anything unknown follows the device. */
const toTheme = (value: unknown): Theme =>
  THEMES.find((theme) => theme === value) ?? "auto";

/** The theme on the page, which is right even when the storage is blocked. */
export const currentTheme = () =>
  toTheme(document.documentElement.dataset.theme);

function show(theme: Theme) {
  const { dataset } = document.documentElement;
  if (theme === "auto") delete dataset.theme;
  else dataset.theme = theme;
  for (const listener of listeners) listener();
}

export function saveTheme(theme: Theme) {
  show(theme);
  try {
    if (theme === "auto") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, theme);
  } catch {
    // The choice still works until the page is loaded again.
  }
}

/** Also follows the choice made in another tab of the browser. */
export function subscribeToTheme(listener: () => void) {
  const onStorage = ({ key, newValue }: StorageEvent) => {
    if (key === THEME_KEY) show(toTheme(newValue));
  };
  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

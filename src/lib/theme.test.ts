import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  currentTheme,
  saveTheme,
  subscribeToTheme,
  THEME_KEY,
  THEME_SCRIPT,
} from "./theme";

let stored: Map<string, string>;
let dataset: Record<string, string>;
let page: EventTarget;

beforeEach(() => {
  stored = new Map();
  dataset = {};
  page = new EventTarget();
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", { documentElement: { dataset } });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const loadPage = () => new Function(THEME_SCRIPT)();

describe("the theme", () => {
  it.each(["light", "dark"] as const)("keeps %s for the next page", (theme) => {
    saveTheme(theme);
    expect(dataset.theme).toBe(theme);

    delete dataset.theme;
    loadPage();
    expect(currentTheme()).toBe(theme);
  });

  it("goes back to the device", () => {
    saveTheme("dark");
    saveTheme("auto");
    expect(stored.size).toBe(0);
    loadPage();
    expect(dataset).toEqual({});
    expect(currentTheme()).toBe("auto");
  });

  it("ignores an unknown value", () => {
    stored.set(THEME_KEY, '"><script>');
    loadPage();
    expect(dataset).toEqual({});
  });

  it("works with a blocked storage", () => {
    const blocked = () => {
      throw new Error("SecurityError");
    };
    vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
    expect(loadPage).not.toThrow();
    saveTheme("dark");
    expect(currentTheme()).toBe("dark");
  });

  it("follows another tab until the end of the subscription", () => {
    const listener = vi.fn();
    const change = (key: string, newValue: string | null) =>
      page.dispatchEvent(
        Object.assign(new Event("storage"), { key, newValue }),
      );
    const stop = subscribeToTheme(listener);

    change("other", "dark");
    expect(listener).not.toHaveBeenCalled();
    change(THEME_KEY, "dark");
    expect(currentTheme()).toBe("dark");
    change(THEME_KEY, null);
    expect(currentTheme()).toBe("auto");
    expect(listener).toHaveBeenCalledTimes(2);

    stop();
    change(THEME_KEY, "dark");
    expect(currentTheme()).toBe("auto");
  });
});

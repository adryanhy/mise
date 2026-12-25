import { beforeEach, describe, expect, it, vi } from "vitest";
import { getCurrentStore } from "./auth";
import { isPresenting, setPresenting } from "./presentation";

const env = vi.hoisted(() => ({ DEMO_MODE: true }));
const jar = vi.hoisted(() => ({ has: vi.fn(), set: vi.fn() }));
vi.mock("@/lib/env", () => ({ getEnv: () => env }));
vi.mock("next/headers", () => ({ cookies: async () => jar }));
vi.mock("./auth", () => ({ getCurrentStore: vi.fn() }));

const store = { name: "Estúdio Exemplo", segment: "estetica", isDemo: true };
beforeEach(() => {
  vi.clearAllMocks();
  env.DEMO_MODE = true;
  jar.has.mockReturnValue(true);
  vi.mocked(getCurrentStore).mockResolvedValue(store);
});

const refusals: [string, boolean, typeof store | null][] = [
  ["without DEMO_MODE", false, store],
  ["in a real store", true, { ...store, isDemo: false }],
  ["without a store", true, null],
];

describe("the presentation", () => {
  it("is on only with its cookie", async () => {
    expect(await isPresenting()).toBe(true);
    jar.has.mockReturnValue(false);
    expect(await isPresenting()).toBe(false);
  });

  it.each(refusals)("does not exist %s", async (_case, mode, current) => {
    env.DEMO_MODE = mode;
    vi.mocked(getCurrentStore).mockResolvedValue(current);
    expect(await isPresenting()).toBe(false);
    await setPresenting(true);
    expect(jar.set.mock.lastCall![1]).toBe("");
  });

  it("starts for this browser session, and ends", async () => {
    await setPresenting(true);
    const [, value, options] = jar.set.mock.lastCall!;
    expect(value).toBe("1");
    expect(options).toMatchObject({ httpOnly: true, sameSite: "lax" });
    expect(options).not.toHaveProperty("expires");
    expect(options).not.toHaveProperty("maxAge");

    await setPresenting(false);
    expect(jar.set.mock.lastCall).toMatchObject([
      expect.any(String),
      "",
      { expires: new Date(0) },
    ]);
  });
});

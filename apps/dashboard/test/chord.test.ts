import { expect, it } from "vitest";
import { chord } from "../src/ui/chord";
import { SCREENS } from "../src/ui/screens";

const press = (pending: boolean, key: string, rest = {}) =>
  chord(pending, { key, ...rest }, SCREENS);

it("owns the key after G, so A opens Autopilot and never reaches the focused card", () => {
  expect(press(false, "g")).toEqual({ pending: true, owned: true });
  expect(press(true, "a")).toMatchObject({ pending: false, owned: true, go: { key: "autopilot" } });
  expect(press(true, "C")).toMatchObject({ owned: true, go: { key: "controller" } });
});

it("owns a key that names no screen too, so a slip after G decides nothing", () => {
  for (const key of ["x", "v", "Enter", "Escape", "z"]) {
    const { go, ...rest } = press(true, key);
    expect(rest).toEqual({ pending: false, owned: true });
    expect(go).toBeUndefined();
  }
});

it("stays pending through Shift and a held G", () => {
  expect(press(true, "Shift").pending).toBe(true);
  expect(press(true, "g", { repeat: true })).toEqual({ pending: true, owned: true });
});

it("leaves every key alone when no jump is pending, and while the operator types", () => {
  for (const key of ["a", "x", "Enter"]) expect(press(false, key).owned).toBe(false);
  expect(press(false, "g", { typing: true })).toEqual({ pending: false, owned: false });
  expect(press(true, "a", { typing: true })).toEqual({ pending: false, owned: false });
  expect(press(true, "k", { modified: true })).toEqual({ pending: false, owned: false });
});

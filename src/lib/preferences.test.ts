import { describe, expect, it } from "vitest";
import { readPreferences } from "./preferences";

const nothing = () => null;

describe("preferences", () => {
  it("starts with the usual ones", () => {
    expect(readPreferences(null, nothing)).toEqual({ indent: "2", wrap: false, remember: true, lens: true, cuts: [0.3, 0.57] });
  });
  it("takes over what earlier versions kept", () => {
    const old = (key: string) => ({ "jsonlens:indent": "tab", "jsonlens:remember": "0" })[key] ?? null;
    expect(readPreferences(null, old)).toMatchObject({ indent: "tab", remember: false });
    expect(readPreferences('{"wrap":true}', old)).toMatchObject({ indent: "2", remember: true, wrap: true });
  });
  it("wraps long lines on a narrow screen, unless somebody chose otherwise", () => {
    expect(readPreferences(null, nothing, true).wrap).toBe(true);
    expect(readPreferences('{"wrap":false}', nothing, true).wrap).toBe(false);
  });
  it("ignores what makes no sense", () => {
    expect(readPreferences("{oops", nothing)).toEqual(readPreferences(null, nothing));
    expect(readPreferences('{"indent":"min","wrap":"yes","cuts":[0.9,0.1]}', nothing)).toEqual(readPreferences(null, nothing));
    expect(readPreferences('{"cuts":[0.2,0.5]}', nothing).cuts).toEqual([0.2, 0.5]);
  });
});

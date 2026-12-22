// What the tests of the workspace have in common: its parts, files to open, and what arrives on the disk.
import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { settle, shoot } from "./site";

export const VIEWER = "/viewer/";
export const text = (page: Page) => page.getByRole("textbox", { name: "JSON text" });
export const tree = (page: Page) => page.getByRole("tree", { name: "JSON tree" });
export const map = (page: Page) => page.getByRole("application", { name: "Map" });
export const search = (page: Page) => page.getByRole("textbox", { name: /Search keys and values/ });
export const status = (page: Page) => page.locator(".status-state");
/** The blocks of the path, from the outside in. */
export const path = (page: Page) => page.locator(".path-step > button").evaluateAll((all) => all.map((one) => one.firstChild?.textContent ?? ""));
export const chosen = (page: Page) => page.locator('.path-step > button[aria-current="location"]');

export const file = (name: string, content: string | Buffer, mimeType = "application/json") => ({ name, mimeType, buffer: typeof content === "string" ? Buffer.from(content) : content });
export const open = (page: Page, ...files: ReturnType<typeof file>[]) => page.locator('input[type="file"]').first().setInputFiles(files);

export async function start(page: Page, address = VIEWER) {
  await page.goto(address);
  await settle(page);
}

/** A picture of something that has just been opened: wait until it stands still. */
export async function picture(page: Page, name: string) {
  await page.waitForTimeout(350);
  await shoot(page, name);
}

/** What arrives on the disk. */
export async function saved(page: Page, act: () => Promise<unknown>) {
  const [download] = await Promise.all([page.waitForEvent("download"), act()]);
  return { name: download.suggestedFilename(), text: readFileSync(await download.path(), "utf8") };
}
export const savedDocument = (page: Page) => saved(page, () => page.keyboard.press("ControlOrMeta+s"));

export async function exported(page: Page, item: RegExp | string) {
  await page.getByRole("button", { name: "Export", exact: true }).click();
  return saved(page, () => page.locator(".menu:popover-open").getByRole("button", { name: item }).first().click());
}

export const serious = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  return violations.filter(({ impact }) => impact === "serious" || impact === "critical").flatMap(({ id, nodes }) => nodes.slice(0, 4).map((node) => `${id}: ${node.target.join(" ")} ${node.any[0]?.message ?? ""}`));
};

export const CREW = `{
  "ship": "Second Try",
  "id": 12345678901234567890,
  "crew": [
    { "name": "Ola", "age": 61, "pay": 1.50 },
    { "name": "Bodil", "age": 34, "pay": 2.10, "note": "Afraid of heights" },
    { "name": "Per", "age": 58, "pay": 0.70 }
  ]
}
`;

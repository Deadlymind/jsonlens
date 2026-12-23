// A document that somebody left open in one design and looks for in the other. Runs with both designs behind the real web server.
import { expect, test, type Page } from "@playwright/test";
import { listen, open, stored } from "./both/steps";

const VIEWER = "/viewer/";
/** What the classic design keeps, letter by letter. */
const kept = async (page: Page) => (await stored(page))["local jsonlens:doc"];
const text = (page: Page) => page.getByRole("textbox", { name: "JSON text" });
const offer = (page: Page) => page.locator(".k-toast").filter({ hasText: "You also changed this in the classic design." });

/** Writes over the whole document of the classic design, and waits until that design has kept it. */
async function writeClassic(page: Page, words: string): Promise<void> {
  await open(page, VIEWER, "classic");
  await page.getByRole("textbox", { name: "JSON document" }).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(words);
  await expect.poll(() => kept(page)).toBe(words);
}

test("the document of the classic design opens in the new one, and stays as it is there", async ({ page }) => {
  const faults = listen(page);
  const first = '{"ship": "Otter One", "seats": 1.50}';
  await writeClassic(page, first);
  await open(page, VIEWER, "new");
  await expect(text(page)).toContainText('"ship": "Otter One"');
  await expect(offer(page)).toHaveCount(0);

  // The work goes on here, and this design keeps it under a name of its own.
  const tree = page.getByRole("tree", { name: "JSON tree" });
  await tree.focus();
  for (const key of ["Home", "ArrowDown", "Enter"]) await page.keyboard.press(key);
  await page.locator(".row-field").fill("Otter Two");
  await page.keyboard.press("Enter");
  await expect(text(page)).toContainText("Otter Two");
  await expect(page.locator(".status-kept")).toContainText("Saved at");
  await page.reload();
  await expect(text(page)).toContainText("Otter Two");
  await expect(offer(page)).toHaveCount(0);
  expect(await kept(page)).toBe(first);
  await open(page, VIEWER, "classic");
  await expect(page.getByRole("textbox", { name: "JSON document" })).toContainText("Otter One");

  // Later it changes there. This design offers it once, and what is open here is one step back.
  const second = '{"ship": "Otter Three"}';
  await writeClassic(page, second);
  await open(page, VIEWER, "new");
  await expect(text(page)).toContainText("Otter Two");
  await offer(page).getByRole("button", { name: "Open that version" }).click();
  await expect(text(page)).toContainText("Otter Three");
  await page.locator(".tool-end").getByRole("button", { name: "Undo" }).click();
  await expect(text(page)).toContainText("Otter Two");
  await expect(page.locator(".status-kept")).toContainText("Saved at");
  await page.reload();
  await expect(text(page)).toContainText("Otter Two");
  await page.waitForTimeout(1500);
  await expect(offer(page)).toHaveCount(0);
  expect(await kept(page)).toBe(second);
  expect(faults).toEqual([]);
});

test("a classic design that was told not to remember anything is not searched", async ({ page }) => {
  const faults = listen(page);
  await writeClassic(page, '{"ship": "Otter One"}');
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("switch", { name: "Remember my last input" }).click();
  await expect.poll(() => kept(page)).toBeUndefined();
  await open(page, VIEWER, "new");
  // The choice counts here as well, until somebody chooses something else in this design.
  await expect(page.getByRole("checkbox", { name: "Remember my work" })).not.toBeChecked();
  await expect(page.locator(".status-state")).toHaveText("Valid JSON");
  await expect(text(page)).not.toContainText("Otter One");
  expect((await stored(page))["local jsonlens:remember"]).toBe("0");
  expect(faults).toEqual([]);
});

test("the switch of this design leaves the classic document alone, Clear saved work takes both", async ({ page }) => {
  const faults = listen(page);
  const words = '{"ship": "Otter One"}';
  await writeClassic(page, words);
  await open(page, VIEWER, "new");
  await expect(text(page)).toContainText("Otter One");
  await expect(page.locator(".status-kept")).toContainText("Saved at");
  await page.getByRole("checkbox", { name: "Remember my work" }).click();
  await expect(page.locator(".k-toast").filter({ hasText: "The classic design has a switch of its own and still keeps a document." })).toBeVisible();
  expect(await kept(page)).toBe(words);

  await open(page, "/privacy/", "new");
  await page.getByRole("button", { name: "Clear saved work" }).click();
  await expect(page.locator(".k-toast").filter({ hasText: "Saved work deleted." })).toBeVisible();
  expect(await kept(page)).toBeUndefined();
  await open(page, VIEWER, "classic");
  await expect(page.getByRole("textbox", { name: "JSON document" })).not.toContainText("Otter One");
  expect(faults).toEqual([]);
});

test("sorting and repairing in the classic design keep every digit and every value", async ({ page }) => {
  const faults = listen(page);
  await writeClassic(page, '{"b": 12345678901234567890, "a": 1.50, "a": 2}');
  await page.getByRole("button", { name: "Sort keys" }).click();
  await expect.poll(() => kept(page)).toBe('{\n  "a": 1.50,\n  "a": 2,\n  "b": 12345678901234567890\n}');
  await writeClassic(page, "{id: 12345678901234567890, price: 1.50,}");
  await page.getByRole("button", { name: "Try to repair" }).first().click();
  await expect.poll(() => kept(page)).toBe('{\n  "id": 12345678901234567890,\n  "price": 1.50\n}');
  expect(faults).toEqual([]);
});

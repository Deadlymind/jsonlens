// The journeys through the workspace, on the built site and with real files.
import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { overflow, settle, shoot, sizes, watch } from "./site";

const VIEWER = "/viewer/";
const text = (page: Page) => page.getByRole("textbox", { name: "JSON text" });
const tree = (page: Page) => page.getByRole("tree", { name: "JSON tree" });
const map = (page: Page) => page.getByRole("application", { name: "Map" });
const search = (page: Page) => page.getByRole("textbox", { name: /Search keys and values/ });
const status = (page: Page) => page.locator(".status-state");
/** The blocks of the path, from the outside in. */
const path = (page: Page) => page.locator(".path-step > button").evaluateAll((all) => all.map((one) => one.firstChild?.textContent ?? ""));
const chosen = (page: Page) => page.locator('.path-step > button[aria-current="location"]');

const file = (name: string, content: string | Buffer, mimeType = "application/json") => ({ name, mimeType, buffer: typeof content === "string" ? Buffer.from(content) : content });
const open = (page: Page, ...files: ReturnType<typeof file>[]) => page.locator('input[type="file"]').first().setInputFiles(files);

async function start(page: Page, address = VIEWER) {
  await page.goto(address);
  await settle(page);
}

/** A picture of something that has just been opened: wait until it stands still. */
async function picture(page: Page, name: string) {
  await page.waitForTimeout(350);
  await shoot(page, name);
}

/** What arrives on the disk. */
async function saved(page: Page, act: () => Promise<unknown>) {
  const [download] = await Promise.all([page.waitForEvent("download"), act()]);
  return { name: download.suggestedFilename(), text: readFileSync(await download.path(), "utf8") };
}
const savedDocument = (page: Page) => saved(page, () => page.keyboard.press("ControlOrMeta+s"));

async function exported(page: Page, item: RegExp | string) {
  await page.getByRole("button", { name: "Export", exact: true }).click();
  return saved(page, () => page.locator(".menu:popover-open").getByRole("button", { name: item }).first().click());
}

const serious = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  return violations.filter(({ impact }) => impact === "serious" || impact === "critical").flatMap(({ id, nodes }) => nodes.slice(0, 4).map((node) => `${id}: ${node.target.join(" ")} ${node.any[0]?.message ?? ""}`));
};

const CREW = `{
  "ship": "Second Try",
  "id": 12345678901234567890,
  "crew": [
    { "name": "Ola", "age": 61, "pay": 1.50 },
    { "name": "Bodil", "age": 34, "pay": 2.10, "note": "Afraid of heights" },
    { "name": "Per", "age": 58, "pay": 0.70 }
  ]
}
`;

test("one selection for text, tree and map", async ({ page }) => {
  const problems = watch(page);
  await start(page);
  await expect(text(page)).toBeVisible();
  await expect(status(page)).toHaveText("Valid JSON");

  await tree(page).focus();
  await page.keyboard.press("End");
  await expect(chosen(page)).toContainText("website");
  await expect(page.locator(".cm-chosen")).toHaveText('"website": null');

  // From the text to the others.
  await page.keyboard.press("Home");
  await expect(chosen(page)).toContainText("ferry.json");
  await text(page).getByText('"Puffin Line"').click();
  await expect(chosen(page)).toContainText("line");
  await expect(tree(page).locator('[aria-selected="true"]')).toContainText("line");
  await expect(page.locator(".map-area .spot.chosen")).toBeVisible();
  await shoot(page, "app-inspect");

  // And from the map.
  const box = (await map(page).boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.45, { steps: 6 });
  await picture(page, "app-lens");
  await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.45);
  await expect.poll(() => path(page)).not.toEqual(["ferry.json", "line"]);
  expect(problems).toEqual([]);
});

test("the map is zoomed with a click, the wheel and the keys", async ({ page }) => {
  await start(page);
  await tree(page).focus();
  await page.keyboard.press("Home");
  await map(page).focus();
  const whole = page.getByRole("button", { name: "Whole document" });
  await expect(whole).toBeHidden();
  await page.keyboard.press("ArrowRight");
  await expect(chosen(page)).not.toContainText("ferry.json");
  const first = await path(page);
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => path(page)).not.toEqual(first);
  await page.keyboard.press("Escape");

  const box = (await map(page).boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.6);
  await page.mouse.wheel(0, -120);
  await expect(whole).toBeVisible();
  await picture(page, "app-zoomed");
  await page.mouse.wheel(0, 120);
  await expect(whole).toBeHidden();
});

test("edits in the tree reach the text, and every step can be taken back", async ({ page }) => {
  await start(page);
  await open(page, file("crew.json", CREW));
  await expect(page.getByText(/Opened crew.json/)).toBeVisible();
  await tree(page).focus();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowDown");
  await expect(chosen(page)).toContainText("ship");

  // A value and a name.
  await page.keyboard.press("Enter");
  await page.locator(".row-field").fill("Third Try");
  await page.keyboard.press("Enter");
  await expect(text(page)).toContainText('"ship": "Third Try"');
  await page.keyboard.press("F2");
  await page.locator(".row-field").fill("boat");
  await picture(page, "app-tree-edit");
  await page.keyboard.press("Enter");
  await expect(text(page)).toContainText('"boat": "Third Try"');

  // Reorder, and remove.
  await page.keyboard.press("Alt+ArrowDown");
  await expect.poll(async () => (await savedDocument(page)).text).toBe(CREW.replace(/  "ship".*\n(  "id".*\n)/, (_, id: string) => `${id}  "boat": "Third Try",\n`));
  await page.keyboard.press("Delete");
  await expect(text(page)).not.toContainText("Third Try");

  // Four steps back, four steps forward.
  for (let step = 0; step < 4; step++) await page.keyboard.press("ControlOrMeta+z");
  expect((await savedDocument(page)).text).toBe(CREW);
  await expect(page.getByRole("button", { name: "Undo" }).first()).toBeEnabled();
  for (let step = 0; step < 4; step++) await page.keyboard.press("ControlOrMeta+Shift+z");
  const { name, text: end } = await savedDocument(page);
  expect(name).toBe("crew.json");
  // Every digit of the long number is still there.
  expect(end).toBe(CREW.replace(/  "ship".*\n/, ""));
});

test("adds a value with the dialog", async ({ page }) => {
  await start(page);
  await open(page, file("crew.json", CREW));
  await tree(page).focus();
  await page.keyboard.press("End");
  await page.keyboard.press("Home");
  await page.getByRole("button", { name: "Add a value" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a key" });
  await dialog.getByLabel("Name").fill("ship");
  await dialog.getByRole("textbox", { name: "Value" }).fill("x");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog.getByRole("alert")).not.toBeEmpty();
  await picture(page, "app-dialog-fault");
  await dialog.getByLabel("Name").fill("sails");
  await dialog.getByRole("button", { name: "Object or list" }).click();
  await dialog.getByRole("textbox", { name: "Value" }).fill('{"main": 2, "spare": 0}');
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(JSON.parse((await savedDocument(page)).text).sails).toEqual({ main: 2, spare: 0 });
});

test("a broken document shows its fracture and is mended", async ({ page }) => {
  await start(page, `${VIEWER}?sample=ferry-broken`);
  const bar = page.locator(".fault-bar");
  await expect(bar).toContainText("Line 83, column 17");
  await expect(page.locator(".map-area .crack")).toBeVisible();
  await settle(page);
  await shoot(page, "app-broken");
  expect(await serious(page)).toEqual([]);
  await bar.getByRole("button", { name: /Line 83/ }).click();
  await expect(text(page)).toBeFocused();
  await bar.getByRole("button", { name: "Mend it" }).click();
  await expect(page.locator(".mended-bar")).toContainText(/Mended in \d+ places/);
  await expect(status(page)).toHaveText("Valid JSON");
  await picture(page, "app-mended");
  const { text: whole } = await savedDocument(page);
  expect(JSON.parse(whole).boats[3].afloat).toBe(false);
  await page.locator(".mended-bar").getByRole("button", { name: "Undo" }).click();
  await expect(bar).toBeVisible();
});

test("finds words and answers JSONPath in every view", async ({ page }) => {
  await start(page);
  await page.locator("body").press("/");
  await expect(search(page)).toBeFocused();
  await page.keyboard.type("Gull");
  await expect(page.locator(".find output")).toHaveText(/^1 of \d+$/);
  await page.keyboard.press("Enter");
  await expect(page.locator(".find output")).toHaveText(/^2 of \d+$/);
  await expect(chosen(page)).toContainText(/boat|name/);
  await picture(page, "app-search");

  await search(page).fill("$.sailings[?(@.minutes < 20)]");
  await expect(page.getByRole("listbox", { name: "Matches" }).getByRole("option")).toHaveCount(2);
  await picture(page, "app-query");
  const { name, text: found } = await saved(page, () => page.locator(".matches").getByRole("button", { name: "Download" }).click());
  expect(name).toBe("query-result.json");
  expect(JSON.parse(found).map(({ minutes }: { minutes: number }) => minutes)).toEqual([15, 15]);
  await search(page).fill("$.sailings[?(");
  await expect(page.locator(".find output")).toHaveText("Not a JSONPath yet");
  await search(page).fill("$..nothing");
  await expect(page.locator(".find output")).toHaveText("No matches");
});

test("a list as a table: sort, filter, change a cell, take it along", async ({ page }) => {
  const problems = watch(page);
  await start(page, `${VIEWER}?tab=table`);
  await open(page, file("crew.json", CREW));
  const grid = page.getByRole("grid", { name: "Table" });
  await expect(page.locator(".table-count")).toHaveText("3 rows");
  await grid.getByRole("button", { name: "age" }).click();
  await expect(grid.getByRole("row").nth(1)).toContainText("Bodil");
  await grid.getByRole("textbox", { name: "Filter age" }).fill(">40");
  await expect(page.locator(".table-count")).toHaveText("2 of 3 rows");
  await expect(grid.getByRole("row").nth(1)).toContainText("Per");

  // Change a cell, and fill one that did not exist.
  await grid.getByRole("gridcell", { name: "58" }).dblclick();
  await grid.locator(".cell-field").fill("59");
  await page.keyboard.press("Enter");
  await expect(grid.getByRole("gridcell", { name: "59" })).toBeVisible();
  await grid.getByRole("row").nth(1).getByRole("gridcell").nth(3).dblclick();
  await grid.locator(".cell-field").fill("Collects spoons");
  await page.keyboard.press("Enter");
  await expect(grid.getByRole("row").nth(1)).toContainText("Collects spoons");
  await picture(page, "app-table-edit");

  const csv = await exported(page, /^CSV/);
  expect(csv.name).toBe("crew.csv");
  expect(csv.text.replaceAll("\r\n", "\n").replace(/^\uFEFF/, "").trim()).toBe("name,age,pay,note\nPer,59,0.70,Collects spoons\nOla,61,1.50,");
  await page.getByRole("tab", { name: "Inspect" }).click();
  await expect(text(page)).toContainText("Collects spoons");
  expect(problems).toEqual([]);
});

test("the table of the sample", async ({ page }) => {
  await start(page, `${VIEWER}?tab=table`);
  await expect(page.getByRole("grid", { name: "Table" })).toBeVisible();
  await picture(page, "app-table");
  expect(await serious(page)).toEqual([]);
});

test("compares two files and writes a patch", async ({ page }) => {
  await start(page, `${VIEWER}?tab=diff`);
  await expect(page.locator(".compare-counts")).toContainText("changed");
  await picture(page, "app-compare");
  expect(await serious(page)).toEqual([]);
  await open(page, file("before.json", '{"a": 1, "list": ["x", "y"], "big": 12345678901234567890}'), file("after.json", '{"list": ["x", "y", "z"], "a": 1, "big": 12345678901234567891}'));
  await expect(page.locator(".compare-counts")).toContainText("1 added");
  await expect(page.locator(".compare-counts")).toContainText("1 changed");
  await page.getByRole("button", { name: "Next difference" }).click();
  await expect(page.locator(".compare-steps")).toContainText("1 of 2");
  const { name, text: patch } = await savedDocument(page);
  expect(name).toBe("changes.patch.json");
  expect(patch).toContain("12345678901234567891");
  expect(JSON.parse(patch)).toHaveLength(2);
  await page.getByRole("button", { name: "Swap" }).click();
  await expect(page.locator(".compare-counts")).toContainText("1 removed");
  await page.getByRole("button", { name: "Hide inputs" }).click();
  await expect(page.locator(".compare-sides")).toBeHidden();
});

test("converts there and back without losing a digit", async ({ page }) => {
  await start(page, `${VIEWER}?tab=convert`);
  await expect(page.getByRole("textbox", { name: "Output" })).toContainText("line: Puffin Line");
  await picture(page, "app-convert");
  expect(await serious(page)).toEqual([]);
  await open(page, file("crew.json", CREW));
  const yaml = await savedDocument(page);
  expect(yaml.name).toBe("crew.yaml");
  expect(yaml.text).toContain("id: 12345678901234567890");
  expect(yaml.text).toContain("pay: 1.50");
  await page.getByRole("button", { name: "Swap direction" }).click();
  const back = await savedDocument(page);
  expect(back.name).toBe("crew.json");
  expect(back.text).toContain("12345678901234567890");
  await page.getByRole("group", { name: "Output format" }).getByRole("button", { name: "TypeScript" }).click();
  await expect(page.getByRole("textbox", { name: "Output" })).toContainText("export interface");
  await open(page, file("boats.csv", "name;seats\nMaybe;18\nSecond Try;120\n", "text/csv"));
  await page.getByRole("group", { name: "Output format" }).getByRole("button", { name: "JSON", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Output" })).toContainText('"seats": 120');
});

test("a schema from the data finds what breaks it", async ({ page }) => {
  await start(page, `${VIEWER}?tab=schema`);
  await expect(page.getByText("The document fits the schema.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "JSON Schema" })).toContainText("json-schema");
  await open(page, file("crew.schema.json", '{"$schema": "https://json-schema.org/draft/2020-12/schema", "required": ["harbour"], "properties": {"season": {"type": "string"}, "fares": {"additionalProperties": {"maximum": 10}}}}'));
  const faults = page.getByRole("list", { name: "Faults" }).getByRole("listitem");
  await expect(faults).toHaveCount(3);
  await faults.filter({ hasText: "season" }).getByRole("button").first().click();
  await expect(chosen(page)).toContainText("season");
  await picture(page, "app-schema");
  expect(await serious(page)).toEqual([]);
});

test("25 MB open in the background while the page stays awake", async ({ page }) => {
  const problems = watch(page);
  await start(page, `${VIEWER}?sample=large`);
  // The page answers while the worker reads.
  const longest = page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let last = performance.now();
        let most = 0;
        const beat = () => {
          const now = performance.now();
          most = Math.max(most, now - last);
          last = now;
          if (document.querySelector(".status")?.textContent?.includes("25")) resolve(most);
          else setTimeout(beat, 16);
        };
        beat();
      }),
  );
  await expect(page.locator(".status")).toContainText("25", { timeout: 40_000 });
  test.info().annotations.push({ type: "longest pause while opening 25 MB", description: `${Math.round(await longest)} ms` });
  await expect(page.locator(".part-bar")).toBeVisible();
  await expect(tree(page).getByRole("treeitem").first()).toBeVisible();
  await page.waitForTimeout(700);
  await shoot(page, "app-large");
  await search(page).fill("ferry");
  await expect(page.locator(".find output")).toHaveText(/of|No matches/, { timeout: 20_000 });
  await tree(page).focus();
  await page.keyboard.press("End");
  await expect(chosen(page)).not.toContainText("event-log", { timeout: 10_000 });
  expect(problems).toEqual([]);
});

test("the work is still there after a reload", async ({ page }) => {
  await start(page);
  await open(page, file("crew.json", CREW));
  await tree(page).focus();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.locator(".row-field").fill("Fourth Try");
  await page.keyboard.press("Enter");
  await expect(page.locator(".status-kept")).toContainText("Saved at");
  await page.reload();
  await settle(page);
  await expect(text(page)).toContainText("Fourth Try");
  await expect(chosen(page)).toContainText("ship");
  // An address with a sample wins, and the own document stays within reach.
  await start(page, `${VIEWER}?sample=ferry`);
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await picture(page, "app-open-menu");
  await page.getByRole("button", { name: /The document before this one/ }).click();
  await expect(text(page)).toContainText("Fourth Try");
});

test("what cannot be opened is explained", async ({ page }) => {
  await start(page);
  await open(page, file("empty.json", ""));
  await expect(page.getByText("There is nothing in it: the text is empty.")).toBeVisible();
  await open(page, file("broken.yaml", "a: [1, 2\nb: 3", "text/yaml"));
  await expect(page.locator(".k-toast, [data-kit]").getByText(/Line \d/).first()).toBeVisible();
  // Nothing was lost on the way.
  expect((await path(page))[0]).toBe("ferry.json");
  await expect(status(page)).toHaveText("Valid JSON");
  // UTF-16 with a mark at the start, as some Windows programs write it.
  await open(page, file("wide.json", Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('{"wide": "Færøerne"}', "utf16le")])));
  await expect(text(page)).toContainText("Færøerne");
  await expect(status(page)).toHaveText("Valid JSON");
});

test("the export menu, and other notations", async ({ page }) => {
  await start(page);
  await open(page, file("crew.json", CREW));
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await picture(page, "app-export-menu");
  expect(await serious(page)).toEqual([]);
  await page.keyboard.press("Escape");
  const min = await exported(page, /^Minified JSON/);
  expect(min.text).toBe('{"ship":"Second Try","id":12345678901234567890,"crew":[{"name":"Ola","age":61,"pay":1.50},{"name":"Bodil","age":34,"pay":2.10,"note":"Afraid of heights"},{"name":"Per","age":58,"pay":0.70}]}');
  const lines = await exported(page, /^JSON Lines/);
  expect(lines.text.trim().split("\n")).toHaveLength(3);
});

test.describe("on a phone", () => {
  test.use({ viewport: sizes.phone, hasTouch: true, isMobile: true });

  test("one view at a time, and the same journey", async ({ page }) => {
    const problems = watch(page);
    await start(page);
    const views = page.getByRole("group", { name: "View" });
    await expect(map(page)).toBeVisible();
    await expect(tree(page)).toBeHidden();
    await shoot(page, "app-phone-map");
    const box = (await map(page).boundingBox())!;
    await page.touchscreen.tap(box.x + box.width * 0.5, box.y + box.height * 0.75);
    await expect.poll(async () => (await path(page)).length).toBeGreaterThan(1);

    await views.getByRole("button", { name: "Tree" }).click();
    await expect(tree(page)).toBeVisible();
    await picture(page, "app-phone-tree");
    await page.getByRole("button", { name: "Change the value" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await picture(page, "app-phone-dialog");
    await page.keyboard.press("Escape");

    await open(page, file("crew.json", CREW));
    await views.getByRole("button", { name: "Text" }).click();
    await expect(text(page)).toContainText("Second Try");
    await shoot(page, "app-phone-text");
    await views.getByRole("button", { name: "Search" }).click();
    await expect(search(page)).toBeFocused();
    await search(page).fill("Ola");
    await expect(page.locator(".find output")).toHaveText("1 of 1");
    await picture(page, "app-phone-search");
    await page.getByRole("button", { name: "Clear search" }).click();

    await views.getByRole("button", { name: "Tree" }).click();
    await page.getByRole("button", { name: "Change the value" }).click();
    const dialog = page.getByRole("dialog", { name: "Change the value" });
    await dialog.getByRole("textbox", { name: "Value" }).fill("Olga");
    await dialog.getByRole("button", { name: "Save the value" }).click();
    await expect(tree(page)).toContainText("Olga");
    await page.getByRole("button", { name: "Undo" }).first().click();
    await expect(tree(page)).toContainText("Ola");
    await page.getByRole("button", { name: "Redo" }).first().click();
    const { text: whole } = await exported(page, /^Save the document/);
    expect(whole).toBe(CREW.replace("Ola", "Olga"));
    await page.waitForTimeout(1200);
    await page.reload();
    await settle(page);
    await views.getByRole("button", { name: "Text" }).click();
    await expect(text(page)).toContainText("Olga");
    expect(await overflow(page)).toEqual([]);
    expect(problems).toEqual([]);
  });

  test("the other tools", async ({ page }) => {
    await start(page, `${VIEWER}?tab=table`);
    await expect(page.getByRole("grid", { name: "Table" })).toBeVisible();
    await shoot(page, "app-phone-table");
    expect(await serious(page)).toEqual([]);
    const tools = page.locator(".tool-switch");
    const go = async (name: string) => {
      await tools.click();
      await page.locator(".menu:popover-open").getByRole("button", { name: new RegExp(`^${name}`) }).click();
      await page.waitForTimeout(700);
    };
    await tools.click();
    await picture(page, "app-phone-tools");
    await page.keyboard.press("Escape");
    await go("Compare");
    await expect(page.locator(".compare-counts")).toContainText("changed");
    await shoot(page, "app-phone-compare");
    expect(await serious(page)).toEqual([]);
    await go("Convert");
    await shoot(page, "app-phone-convert");
    expect(await serious(page)).toEqual([]);
    await go("Schema");
    await shoot(page, "app-phone-schema");
    expect(await serious(page)).toEqual([]);
    expect(await overflow(page)).toEqual([]);
  });
});

for (const [lang, size] of [["de", "desktop"], ["ar", "desktop"], ["de", "phone"], ["ar", "phone"]] as const) {
  test(`${lang} on a ${size}`, async ({ page }) => {
    await page.setViewportSize(sizes[size]);
    await start(page, `${VIEWER}?lang=${lang}`);
    await page.waitForTimeout(800);
    await shoot(page, `app-${lang}-${size}`);
    expect(await overflow(page)).toEqual([]);
    for (const tab of ["table", "diff", "convert", "schema"]) {
      await start(page, `${VIEWER}?tab=${tab}&lang=${lang}`);
      expect(await overflow(page)).toEqual([]);
      if (tab === "diff" || tab === "convert") await shoot(page, `app-${lang}-${size}-${tab}`);
    }
  });
}

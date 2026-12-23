// What this app promises first: nobody's data changes without a word about it. And what makes long files usable.
import { expect, test, type Page } from "@playwright/test";
import { overflow, settle, sizes, watch } from "./site";
import { CREW, VIEWER, chosen, exported, file, open, picture, savedDocument, search, start, status, text, tree } from "./workspace";

/** A message with these words. There can be several at once. */
const message = (page: Page, words: string) => page.locator(".k-toast").filter({ hasText: words });
/** Selects the first value of the document in the tree and starts to change it. */
const changeFirst = async (page: Page) => {
  await tree(page).focus();
  for (const key of ["Home", "ArrowDown", "Enter"]) await page.keyboard.press(key);
};

test("Escape forgets what was typed into a row or a cell", async ({ page }) => {
  await start(page);
  await open(page, file("crew.json", CREW));
  await expect(tree(page)).toContainText("Second Try");
  await changeFirst(page);
  await page.locator(".row-field").fill("Third Try");
  await page.keyboard.press("Escape");
  await expect(page.locator(".row-field")).toHaveCount(0);
  await expect(tree(page)).toContainText("Second Try");
  expect((await savedDocument(page)).text).toBe(CREW);

  await page.getByRole("tab", { name: "Table" }).click();
  const grid = page.getByRole("grid", { name: "Table" });
  await grid.getByRole("gridcell", { name: "58" }).dblclick();
  await grid.locator(".cell-field").fill("59");
  await page.keyboard.press("Escape");
  await expect(grid.locator(".cell-field")).toHaveCount(0);
  await expect(grid.getByRole("gridcell", { name: "58" })).toBeVisible();
  await page.getByRole("tab", { name: "Inspect" }).click();
  expect((await savedDocument(page)).text).toBe(CREW);
});

test("the dialog for a value keeps what nobody touched, and what was typed", async ({ page }) => {
  const note = '{"note": "one\\r\\ntwo\\r\\nthree \\u2028"}';
  await start(page);
  await open(page, file("note.json", note));
  await expect(status(page)).toHaveText("Valid JSON");
  const dialog = page.getByRole("dialog", { name: "Change the value" });
  const field = dialog.getByRole("textbox", { name: "Value" });
  // Saved without a change: not one letter moves, also no escape.
  await changeFirst(page);
  await expect(field).toBeFocused();
  await dialog.getByRole("button", { name: "Save the value" }).click();
  await expect(dialog).toBeHidden();
  expect((await savedDocument(page)).text).toBe(note);
  // One line changes, the line ends of Windows stay.
  await changeFirst(page);
  await field.fill((await field.inputValue()).replace("two", "2"));
  // A press beside the dialog is not an answer once something was typed.
  await page.mouse.click(6, 300);
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Save the value" }).click();
  await expect(dialog).toBeHidden();
  expect(JSON.parse((await savedDocument(page)).text)).toEqual({ note: "one\r\n2\r\nthree \u2028" });
  await changeFirst(page);
  await expect(dialog).toBeVisible();
  await page.mouse.click(6, 300);
  await expect(dialog).toBeHidden();
});

test("a file with other letters than UTF-8 is read right, and the page says so", async ({ page }) => {
  await start(page);
  // Windows-1252: 0xF8 is ø and 0x80 is the euro sign.
  await open(page, file("fares.json", Buffer.from('{"town": "Troms\u00f8", "fare": "5 \u0080"}', "latin1")));
  await expect(text(page)).toContainText("Tromsø");
  await expect(text(page)).toContainText("5 €");
  await expect(message(page, "fares.json was written in Windows-1252.")).toBeVisible();
});

test("what JSON has no place for is said when a file is read", async ({ page }) => {
  await start(page);
  await open(page, file("mask.yaml", "# set by Per\nmask: 0x1F\nratio: 1.10\nlong: 12345678901234567890\n10: ten\n2: two\n", "text/yaml"));
  await expect(message(page, "Comments are left out, because JSON has none.")).toBeVisible();
  await expect(message(page, "One number is written the way JSON has it: 0x1F became 31.")).toBeVisible();
  await picture(page, "app-notes");
  await expect(text(page)).toContainText('"ratio": 1.10');
  expect((await savedDocument(page)).text.replace(/\s+/g, "")).toBe('{"mask":31,"ratio":1.10,"long":12345678901234567890,"10":"ten","2":"two"}');
});

test("mending shows what was there and what is there now", async ({ page }) => {
  await start(page);
  await open(page, file("loose.json", '{\n  "size": größe,\n  "crew": 12 monkeys\n}'));
  await page.locator(".fault-bar").getByRole("button", { name: "Mend it" }).click();
  const bar = page.locator(".mended-bar");
  await expect(bar.locator("del")).toHaveText(["größe", "12 monkeys"]);
  await expect(bar.locator("ins")).toHaveText(['"größe"', '"12 monkeys"']);
  await picture(page, "app-mended-guess");
  // The text goes to that line, tree and map go to its value.
  await bar.getByRole("button", { name: "Line 3" }).click();
  await expect(chosen(page)).toContainText("crew");
  expect((await savedDocument(page)).text).toBe('{\n  "size": "größe",\n  "crew": "12 monkeys"\n}');
});

test("a column that is hidden stays out of the files", async ({ page }) => {
  await start(page, `${VIEWER}?tab=table`);
  await open(page, file("crew.json", CREW));
  const grid = page.getByRole("grid", { name: "Table" });
  await expect(grid).toContainText("1.50");
  await page.getByRole("button", { name: "Columns" }).click();
  await page.locator(".menu:popover-open").getByRole("button", { name: /^pay/ }).click();
  await page.keyboard.press("Escape");
  await expect(grid).not.toContainText("1.50");
  const csv = await exported(page, /^CSV/);
  expect(csv.text.replaceAll("\r\n", "\n").replace(/^\uFEFF/, "").trim()).toBe("name,age,note\nOla,61,\nBodil,34,Afraid of heights\nPer,58,");
  const json = await exported(page, "JSON");
  expect(JSON.parse(json.text)).toEqual([{ name: "Ola", age: 61 }, { name: "Bodil", age: 34, note: "Afraid of heights" }, { name: "Per", age: 58 }]);
});

test("Compare says in which way two texts are the same", async ({ page }) => {
  await start(page, `${VIEWER}?tab=diff`);
  const verdict = page.locator(".compare-stage .over");
  const before = file("before.json", '{"a": 1, "b": 2}');
  await open(page, before, file("after.json", '{"b": 2, "a": 1.0}'));
  await expect(verdict).toContainText("Both documents hold the same values.");
  await picture(page, "app-compare-same");
  await open(page, before, file("copy.json", '{"a": 1, "b": 2}'));
  await expect(verdict).toHaveText("Both texts are the same, letter for letter.");
  await open(page, before, file("twice.json", '{"a": 5, "a": 1, "b": 2}'));
  await expect(page.locator(".compare-result")).toContainText("“a” is there more than once in the same object. Only its last value was compared.");
});

test("a schema that could not be used is not called a fit", async ({ page }) => {
  await start(page, `${VIEWER}?tab=schema`);
  await expect(page.getByText("The document fits the schema.")).toBeVisible();
  await open(page, file("boat.schema.json", '{"$schema": "https://json-schema.org/draft/2020-12/schema", "$ref": "https://example.com/boat.json"}'));
  await expect(page.getByText("Not everything could be checked.")).toBeVisible();
  await expect(page.getByText("The document fits the schema.")).toBeHidden();
  await picture(page, "app-schema-part");
});

test("the texts of Compare, Convert and Schema are there after a reload", async ({ page }) => {
  const tool = (name: string) => page.getByRole("tab", { name, exact: true }).click();
  await start(page, `${VIEWER}?tab=diff`);
  await open(page, file("spring.json", '{"seats": 48}'), file("summer.json", '{"seats": 52}'));
  await expect(page.locator(".compare-counts")).toContainText("1 changed");
  await tool("Convert");
  await open(page, file("boats.csv", "name;seats\nMaybe;18\n", "text/csv"));
  await expect(page.getByRole("textbox", { name: "Output" })).toContainText("name: Maybe");
  await tool("Schema");
  const schema = page.getByRole("textbox", { name: "JSON Schema" });
  await open(page, file("crew.schema.json", '{"$schema": "https://json-schema.org/draft/2020-12/schema", "required": ["harbour"]}'));
  await expect(schema).toContainText("harbour");
  // Written a moment after the last change.
  await page.waitForTimeout(1500);
  await page.reload();
  await settle(page);
  await expect(schema).toContainText("harbour");
  await tool("Convert");
  await expect(page.getByRole("textbox", { name: "Input" })).toContainText("Maybe;18");
  await tool("Compare");
  await expect(page.locator(".compare-sides")).toContainText("spring.json");
  await expect(page.locator(".compare-sides")).toContainText('"seats": 52');
});

test("find and replace reach the whole of a long text", async ({ page }) => {
  test.slow();
  const boats = Array.from({ length: 200_000 }, (_, k) => `{"id": ${k}, "boat": "${k === 7 || k === 199_990 ? "Stubborn Gull" : "Maybe"}"}`);
  const whole = `[\n${boats.join(",\n")}\n]`;
  expect(whole.length).toBeGreaterThan(5_000_000);
  await start(page);
  await open(page, file("boats.json", whole));
  await expect(page.locator(".part-bar")).toBeVisible({ timeout: 40_000 });
  await page.getByRole("button", { name: "Layout of the text" }).click();
  await page.locator(".menu:popover-open").getByRole("button", { name: "Find and replace" }).click();
  const panel = page.locator(".cm-search");
  await panel.locator("[name=search]").fill("Stubborn Gull");
  await panel.locator("input[name=replace]").fill("Skua");
  // One place is at the beginning, the other one far below the part that is shown.
  await panel.locator("[name=next]").click();
  await expect(text(page)).toContainText('"id": 7,');
  await panel.locator("[name=next]").click();
  await expect(text(page)).toContainText('"id": 199990,', { timeout: 20_000 });
  await expect(panel).toBeVisible();
  await panel.locator("[name=replaceAll]").click();
  await expect(message(page, "2 places in the whole document were replaced.")).toBeVisible({ timeout: 20_000 });
  const { text: now } = await savedDocument(page);
  expect(now === whole.replaceAll("Stubborn Gull", "Skua")).toBe(true);
});

test("a long file never stands beside what is known about the one before", async ({ page }) => {
  test.slow();
  await start(page);
  await open(page, file("crew.json", CREW));
  await expect(tree(page)).toContainText("Second Try");
  // What stands around the new text, from one picture to the next.
  await page.evaluate(() => {
    const said = new Set<string>();
    Object.assign(window, { said });
    const words = (place: string) => document.querySelector(place)?.textContent ?? "";
    const before = { legend: words(".legend"), facts: words(".status ul") };
    const look = () => {
      if (words(".cm-content").includes("Stubborn Gull") || words(".table-tool")) {
        if (words('.pane[data-part="tree"]').includes("Second Try")) said.add("the old tree");
        if (words(".legend") === before.legend) said.add("the old map");
        if (words(".status ul") === before.facts) said.add("the old facts");
        for (const one of document.querySelectorAll('.pane[data-part="tree"] .pane-empty, .table-tool .pane-empty')) said.add(one.textContent ?? "");
      }
      requestAnimationFrame(look);
    };
    look();
  });
  await open(page, file("boats.json", `[${'{"boat": "Stubborn Gull", "seats": 48, "days": [true, false, true]},'.repeat(400_000)}{"boat": "Maybe"}]`));
  await expect(tree(page)).toContainText("400,001", { timeout: 40_000 });
  await expect(tree(page)).not.toContainText("Second Try");
  // The table has to look through the document as well before it can say what is in it.
  await page.getByRole("tab", { name: "Table" }).click();
  await expect(page.getByRole("grid", { name: "Table" })).toContainText("Stubborn Gull", { timeout: 40_000 });
  expect(await page.evaluate(() => [...(window as unknown as { said: Set<string> }).said])).toEqual(["Reading the document…"]);
});

test("a query that is none yet says why, and the list of keys knows the tree and the map", async ({ page }) => {
  await start(page);
  await search(page).fill("$.sailings[?(");
  await expect(page.locator(".find output")).toHaveText("Not a JSONPath yet");
  await expect(page.locator(".find-reason")).toBeVisible();
  await expect(page.locator(".find-reason")).not.toBeEmpty();
  await picture(page, "app-query-reason");
  await search(page).fill("");
  await expect(page.locator(".find-reason")).toHaveCount(0);
  await tree(page).focus();
  await page.keyboard.press("?");
  const keys = page.locator(".k-shortcuts");
  for (const part of ["Tree", "Map"]) await expect(keys.getByRole("heading", { name: part, exact: true })).toBeVisible();
});

for (const [kind, space] of [["spaces", "  "], ["tabs", "\t"]]) {
  test(`wrapped lines hang under their own beginning, with ${kind}`, async ({ page }) => {
    await start(page);
    await open(page, file("walk.json", JSON.stringify({ walk: { note: "Walk along the quay until the sheds end. ".repeat(20).trim() } }, null, space)));
    const line = text(page).locator(".cm-line").filter({ hasText: "Walk along" });
    /** Where the rows of the line begin, and where its first letter stands. */
    const look = () => line.evaluate((one) => {
      const range = document.createRange();
      range.selectNodeContents(one);
      const rows = new Map<number, number>();
      for (const { left, top, width } of range.getClientRects()) if (width > 0) rows.set(Math.round(top), Math.min(rows.get(Math.round(top)) ?? 1e9, left));
      const walk = document.createTreeWalker(one, NodeFilter.SHOW_TEXT);
      let node = walk.nextNode() as Text;
      while (!node.data.includes('"')) node = walk.nextNode() as Text;
      range.setStart(node, node.data.indexOf('"'));
      range.setEnd(node, node.data.indexOf('"') + 1);
      return { first: range.getBoundingClientRect().left, begins: [...rows].sort(([a], [b]) => a - b).map(([, left]) => left) };
    });
    const { first: before } = await look();
    await page.getByRole("button", { name: "Layout of the text" }).click();
    await page.locator(".menu:popover-open").getByRole("button", { name: "Wrap long lines" }).click();
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await line.boundingBox())!.height).toBeGreaterThan(60);
    const { first, begins } = await look();
    // The line itself stays where it was, its rest stands a little further in.
    expect(Math.abs(first - before)).toBeLessThan(1.5);
    expect(begins.length).toBeGreaterThan(3);
    for (const left of begins.slice(1)) expect(left).toBeGreaterThan(first + 5);
    if (space !== "\t") await picture(page, "app-wrapped");
  });
}

test("both sides of Convert start at the same height", async ({ page }) => {
  await start(page, `${VIEWER}?tab=convert`);
  const tops = () => page.locator(".convert .code-host").evaluateAll((all) => all.map((one) => Math.round(one.getBoundingClientRect().top)));
  await open(page, file("boats.csv", "name;seats\nMaybe;18\n", "text/csv"));
  for (const to of ["JSON", "YAML", "TypeScript"]) {
    await page.getByRole("group", { name: "Output format" }).getByRole("button", { name: to, exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Output" })).toContainText(to === "TypeScript" ? "interface" : "Maybe");
    await expect.poll(async () => new Set(await tops()).size, { message: to }).toBe(1);
  }
});

for (const width of [320, 360]) {
  test(`German in a window of ${width} pixels`, async ({ page }) => {
    const problems = watch(page);
    await page.setViewportSize({ width, height: 640 });
    for (const tab of ["", "tab=table&", "tab=diff&", "tab=convert&", "tab=schema&"]) {
      await start(page, `${VIEWER}?${tab}lang=de`);
      await expect(page.locator("html")).toHaveAttribute("lang", "de");
      // The names of the app and of the tool stand in one line, and Export can be reached.
      for (const name of [".brand > span", ".tool-switch > span"]) {
        const lines = await page.locator(name).evaluate((one) => {
          const range = document.createRange();
          range.selectNodeContents(one);
          return new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size;
        });
        expect(lines, `${tab} ${name}`).toBe(1);
      }
      await expect(page.locator(".tool-end .btn.main")).toBeInViewport({ ratio: 0.98 });
      expect(await overflow(page), tab).toEqual([]);
      await picture(page, `app-de-${width}${tab.slice(3, -1)}`);
    }
    expect(problems).toEqual([]);
  });
}

test("on a tablet the names of the pages have room in every language, or stand in the menu", async ({ page }) => {
  const problems = watch(page);
  for (const [lang, name] of [["ru", "Конфиденциальность"], ["uk", "Конфіденційність"], ["pt", "Privacidade"]]) {
    for (const route of ["/", VIEWER]) {
      await page.goto(`${route}?lang=${lang}`);
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await expect(page.locator("#pages")).toContainText(name);
      const heights = new Set<number>();
      for (const width of [768, 834, 900, 1024, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const bar = await page.locator(".top").evaluate((top) => {
          const lines = (node: Node) => {
            const range = document.createRange();
            range.selectNodeContents(node);
            return new Set([...range.getClientRects()].filter((box) => box.width > 0).map((box) => Math.round(box.top))).size;
          };
          // Every name here has fewer lines than words, or as many: more of them means that a word was torn apart.
          const torn = [...top.querySelectorAll("#pages a[href]:not([data-design]), .brand > span")].filter((one) => lines(one) > (one.textContent ?? "").trim().split(/\s+/).length);
          // The mark of the open page must not run through its name.
          const open = top.querySelector("#pages a[aria-current=page]");
          let mark = 0;
          if (open) {
            const range = document.createRange();
            range.selectNodeContents(open);
            const under = getComputedStyle(open, "::after");
            mark = open.getBoundingClientRect().bottom - Number.parseFloat(under.bottom) - Number.parseFloat(under.height) - Math.max(...[...range.getClientRects()].map((box) => box.bottom));
          }
          return { torn: torn.map((one) => one.textContent), height: Math.round(top.getBoundingClientRect().height), mark };
        });
        expect(bar.torn, `${lang} ${route} ${width}`).toEqual([]);
        expect(bar.mark, `${lang} ${route} ${width}: the mark of the open page`).toBeGreaterThan(-2.5);
        heights.add(bar.height);
      }
      expect([...heights], `${lang} ${route}: height of the bar`).toHaveLength(1);
      expect(await overflow(page)).toEqual([]);
      // Below that there is no room for three long names beside the buttons.
      await page.setViewportSize({ width: 744, height: 900 });
      await expect(page.locator(".pages-button")).toBeVisible();
      await expect(page.locator("#pages")).toBeHidden();
    }
  }
  expect(problems).toEqual([]);
});

test("names keep their typeface in Arabic, where the page has another one", async ({ page }) => {
  await start(page, `${VIEWER}?lang=ar`);
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  for (const name of [".brand > span", ".legend > li > [translate=no]"]) await expect(page.locator(name).first(), name).toHaveCSS("font-family", /Hanken Grotesk/);
  await start(page, `${VIEWER}?tab=convert&lang=ar`);
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await expect(page.locator(".convert-way .choice > button").first()).toHaveCSS("font-family", /Hanken Grotesk/);
});

test.describe("on a phone", () => {
  test.use({ viewport: sizes.phone, hasTouch: true, isMobile: true });

  test("the header has its buttons in the order of all apps, the other design is in the menu", async ({ page }) => {
    await start(page);
    const seen = () => page.locator(".top .tools > *").evaluateAll((all) => all.filter((one) => one.checkVisibility()).map((one) => one.getAttribute("aria-label") ?? one.getAttribute("title")));
    const [language, theme, menu, loadout, ...more] = await seen();
    expect(language).toMatch(/language/i);
    expect(theme).toMatch(/theme|dark|light/i);
    expect(menu).toBe("Open menu");
    expect(loadout).toMatch(/loadout|apps/i);
    expect(more).toEqual([]);
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(page.locator("#pages").getByRole("link", { name: "Classic design" })).toBeVisible();
    await picture(page, "app-phone-menu");
  });
});

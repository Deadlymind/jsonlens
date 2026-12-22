// Details of the workspace, and every page at sizes and in languages where things get tight.
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { overflow, shoot, sizes } from "./site";
import { CREW, VIEWER, chosen, file, open, path, picture, savedDocument, serious, start, status, text, tree } from "./workspace";

/** Words that do not fit into the box they are in. */
const cut = (page: Page, boxes: string) =>
  page.locator(boxes).evaluateAll((all) => all.filter((one) => one.clientWidth > 0 && (one.scrollHeight > one.clientHeight + 1 || one.scrollWidth > one.clientWidth + 1)).map((one) => one.textContent));

test("long texts are compared word by word, and can be read in full", async ({ page }) => {
  const long = `${"Walk along the quay until the sheds end. ".repeat(12)}Then knock on the blue door and wait.`;
  const before = { note: long, crew: [{ name: "Ola", age: 61 }], same: { a: 1, b: [1, 2] }, seats: 48 };
  const after = { ...before, note: long.replace("blue", "red"), seats: 52 };
  await start(page, `${VIEWER}?tab=diff`);
  await open(page, file("before.json", JSON.stringify(before)), file("after.json", JSON.stringify(after)));
  await expect(page.locator(".compare-counts")).toContainText("2 changed");
  const marks = page.locator(".rows mark");
  await expect(marks).toHaveText(["blue", "red"]);
  for (const mark of await marks.all()) await expect(mark).toBeInViewport();

  await marks.first().click();
  const whole = page.getByRole("group", { name: "The whole value" });
  await expect(whole).toContainText(long);
  await expect(whole.locator("mark")).toHaveText(["blue", "red"]);
  await expect(whole.locator("mark").first()).toBeInViewport();
  await picture(page, "app-compare-whole");
  expect(await serious(page)).toEqual([]);
  await page.keyboard.press("n");
  await expect(page.locator(".compare-steps")).toContainText("2 of 2");
  await expect(whole).toBeHidden();
  await page.keyboard.press("p");
  await expect(whole).toContainText(long);
  await whole.getByRole("button", { name: "Close" }).click();
  await expect(whole).toBeHidden();
  // Something that is folded away can be read as well.
  await page.locator(".rows .line").filter({ hasText: '"crew"' }).click();
  await expect(whole).toContainText('"Ola"');
});

test("a text that is not JSON is read as what it is", async ({ page }) => {
  await start(page);
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await page.locator(".menu:popover-open").getByRole("button", { name: /^Paste a text/ }).click();
  const dialog = page.getByRole("dialog", { name: "Paste JSON, YAML or CSV" });
  await dialog.getByRole("textbox").fill("ship: Second Try\ncrew:\n  - name: Ola\n    age: 61\n");
  await dialog.getByRole("button", { name: "Open" }).click();
  await expect(page.getByText("pasted.yaml was read as YAML and is JSON now.")).toBeVisible();
  await expect(text(page)).toContainText('"ship": "Second Try"');
  await expect(status(page)).toHaveText("Valid JSON");

  // Written over the text itself, it is a fault first, with the right way out.
  await text(page).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText("name;seats\nMaybe;18\nStubborn Gull;48");
  await expect(page.locator(".fault-bar")).toContainText("This looks like CSV.");
  await picture(page, "app-looks-like");
  await page.getByRole("button", { name: "Read it as CSV" }).click();
  await expect(status(page)).toHaveText("Valid JSON");
  await expect(text(page)).toContainText('"seats": 48');
  await page.getByRole("button", { name: "Undo" }).first().click();
  await expect(text(page)).toContainText("Stubborn Gull;48");
});

test("what a file replaces in the other tools comes back with Undo", async ({ page }) => {
  const message = page.locator(".k-toast");
  await start(page, `${VIEWER}?tab=diff`);
  const sides = page.locator(".compare-sides");
  // Of three files the first two are compared, and the message says which.
  await open(page, file("spring.json", '{"seats": 48}'), file("summer.json", '{"seats": 52}'), file("autumn.json", '{"seats": 50}'));
  await expect(message).toContainText("Opened spring.json, summer.json");
  await open(page, file("north.json", '{"seats": 18}'), file("south.json", '{"seats": 20}'));
  await expect(sides).toContainText("north.json");
  await message.getByRole("button", { name: "Undo" }).click();
  await expect(sides).toContainText("summer.json");
  await expect(sides).toContainText('"seats": 52');

  await start(page, `${VIEWER}?tab=convert`);
  const output = page.getByRole("textbox", { name: "Output" });
  await open(page, file("crew.json", CREW));
  await expect(output).toContainText("ship: Second Try");
  await open(page, file("boats.csv", "name;seats\nMaybe;18\n", "text/csv"));
  await expect(output).toContainText("name: Maybe");
  await message.getByRole("button", { name: "Undo" }).click();
  await expect(output).toContainText("ship: Second Try");
});

test("the selected value can be changed from anywhere with the keyboard", async ({ page }) => {
  await start(page);
  await open(page, file("crew.json", CREW));
  await tree(page).focus();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(chosen(page)).toContainText("id");
  // Nothing has the focus.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Alt+ArrowUp");
  await expect.poll(async () => (await savedDocument(page)).text.replace(/\s+/g, "").slice(0, 32)).toBe('{"id":12345678901234567890,"ship');
  await page.keyboard.press("Delete");
  await expect(tree(page)).not.toContainText("12345678901234567890");
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+z");
  expect((await savedDocument(page)).text).toBe(CREW);
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Change the value" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.keyboard.press("?");
  await expect(page.getByRole("heading", { name: "Selected value" })).toBeVisible();
  await picture(page, "app-shortcuts");
});

test("a table says what is in its columns, drawn to scale", async ({ page }) => {
  await start(page, `${VIEWER}?tab=table`);
  await open(page, file("boats.json", JSON.stringify([{ name: "Gull", seats: 48, horn: true }, { name: "Tern", seats: 120 }, { name: "Auk", horn: null }, { name: "Skua" }])));
  const shares = page.locator(".grid-share");
  await expect(shares).toHaveCount(3);
  expect(await shares.evaluateAll((all) => all.map((bar) => [...bar.children].map((piece) => Math.round((100 * piece.getBoundingClientRect().width) / bar.getBoundingClientRect().width))))).toEqual([[100], [50], [25, 25]]);
  await expect(shares.nth(1)).toHaveAttribute("title", "2 filled, 2 empty");
});

test("the questions are a map as well", async ({ page }) => {
  await start(page, "/faq/");
  const contents = page.getByRole("navigation", { name: "Questions on this page" });
  await expect(contents.getByRole("link")).toHaveCount(14);
  expect(await cut(page, ".faq-map li a")).toEqual([]);
  expect(await serious(page)).toEqual([]);
  await contents.getByRole("link", { name: "Does it work offline?" }).click();
  await expect(page).toHaveURL(/#offline$/);
  await expect(page.getByRole("heading", { name: "Does it work offline?" })).toBeInViewport();
  await page.getByRole("link", { name: "Open it in the viewer" }).click();
  await expect(chosen(page)).toContainText("mainEntity");
  expect((await path(page))[0]).toBe("faq.json");
  await expect(status(page)).toHaveText("Valid JSON");
});

for (const [width, height] of [[1024, 768], [360, 740]] as const) {
  test(`every tool at ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const [name, address] of [["home", "/"], ["faq", "/faq/"], ["viewer", VIEWER], ["table", `${VIEWER}?tab=table`], ["compare", `${VIEWER}?tab=diff`], ["convert", `${VIEWER}?tab=convert`], ["schema", `${VIEWER}?tab=schema`]]) {
      await start(page, address);
      await page.waitForTimeout(400);
      expect(await overflow(page), name).toEqual([]);
      // Letters stand in the middle of their rows, whatever the pointer and the width of the window are.
      expect(await page.locator(".cell, .rows .half").evaluateAll((all) => all.filter((one) => one.scrollHeight > one.clientHeight + 1).length), name).toBe(0);
      await shoot(page, `at-${width}-${name}`);
    }
    // The lens is what this is about: it is on the first screen.
    await start(page, "/");
    await expect(page.locator(".hero .lens")).toBeInViewport({ ratio: 0.9 });
  });
}

for (const lang of ["de", "ar", "ru", "bn"]) {
  test(`the pages around the workspace in ${lang}`, async ({ page }) => {
    for (const size of ["desktop", "tablet", "phone"] as const) {
      await page.setViewportSize(sizes[size]);
      await start(page, `/?lang=${lang}`);
      await page.waitForTimeout(500);
      expect(await overflow(page), size).toEqual([]);
      if (size !== "tablet") await shoot(page, `home-${lang}-${size}`);
      if (size === "desktop") await shoot(page, `home-${lang}-whole`, true);
      await start(page, `/faq/?lang=${lang}`);
      expect(await cut(page, ".faq-map li a"), size).toEqual([]);
      if (size === "desktop") await shoot(page, `faq-${lang}`);
    }
  });
}

test("the picture for shared links has the letters of every language", async ({ page }) => {
  test.slow();
  const card = readFileSync("e2e/social-card.html", "utf8").replaceAll("{{name}}", "JSONLens");
  const lines: Record<string, string> = JSON.parse(readFileSync("public/social/copy.json", "utf8"));
  const inside = await page.context().newCDPSession(page);
  await inside.send("DOM.enable");
  await inside.send("CSS.enable");
  /** What draws the line, apart from the typefaces that the site brings along. A letter that nothing has becomes an empty box of one of these. */
  const strangers = async () => {
    const { root } = await inside.send("DOM.getDocument", { depth: 0 });
    const { nodeId } = await inside.send("DOM.querySelector", { nodeId: root.nodeId, selector: ".card-text" });
    const { fonts } = await inside.send("CSS.getPlatformFontsForNode", { nodeId });
    return fonts.length ? fonts.filter((font) => !font.isCustomFont).map((font) => `${font.familyName}: ${font.glyphCount}`) : ["nothing is drawn"];
  };
  for (const [lang, line] of Object.entries(lines)) {
    // These three are drawn with the typefaces of the computer.
    if (["ja", "ko", "zh"].includes(lang)) continue;
    await start(page, `/?lang=${lang}`);
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await page.evaluate((markup) => {
      const frame = document.createElement("div");
      frame.setAttribute("translate", "no");
      frame.innerHTML = markup;
      document.body.append(frame);
    }, card.replaceAll("{{text}}", line));
    await expect.poll(strangers, { message: lang }).toEqual([]);
  }
});

test("data runs from left to right on a page that runs from right to left", async ({ page }) => {
  await start(page, `${VIEWER}?tab=diff&lang=ar`);
  await expect(page.locator(".half").first()).toBeVisible();
  const sides = await page.locator(".line").first().locator(".half").evaluateAll((all) => all.map((one) => ({ left: one.getBoundingClientRect().left, way: getComputedStyle(one).direction })));
  expect(sides.map(({ way }) => way)).toEqual(["ltr", "ltr"]);
  // The original comes first, and that is on the right here, like its text above.
  expect(sides[0].left).toBeGreaterThan(sides[1].left);
});

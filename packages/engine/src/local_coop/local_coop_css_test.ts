/**
 * The co-op style sheet (M20 contract §10.2–10.4): a co-op Game adds one scoped
 * `<style data-toyart-local-coop>` that styles the number chips, badges, prompt and arrows, and
 * removes it on stop; a single-Player Game adds none.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createGame, setLogLevel } from "../../mod.ts";
import { FakeUiDocument } from "../../../ui/src/testing/fake_dom.ts";
import { LOCAL_COOP_CSS, mountLocalCoopCss } from "./local_coop_css.ts";
import { coopLevel, slotCharacter } from "./local_coop_test_kit.ts";

setLogLevel("physics", "error");

const level = coopLevel("css", [slotCharacter(0, 0)]);
const SHEET = "style[data-toyart-local-coop]";

Deno.test("every co-op rule is scoped to the Overlay and styles each co-op class", () => {
  const rules = LOCAL_COOP_CSS.split("}").map((rule) => rule.trim()).filter((rule) => rule !== "");
  for (const rule of rules) {
    const selectors = rule.slice(0, rule.indexOf("{")).split(",");
    for (const selector of selectors) {
      assert(selector.trim().startsWith("[data-toyart-overlay] "), `unscoped: ${selector}`);
    }
  }
  for (
    const name of [
      ".toy-player-hud",
      ".toy-player-number",
      ".toy-player-badge",
      ".toy-player-prompt",
      ".toy-offscreen-arrow",
    ]
  ) {
    const styled = [" ", ",", ":"].some((next) => LOCAL_COOP_CSS.includes(`${name}${next}`));
    assert(styled, `no rule for ${name}`);
  }
});

Deno.test("M18 §13.3: every co-op text size follows the Text Scale", () => {
  const sizes = [...LOCAL_COOP_CSS.matchAll(/font-size:\s*([^;}]+)/g)].map((match) => match[1]);
  assert(sizes.length > 0);
  for (const size of sizes) {
    assert(size.includes("--toy-text-scale") || size.includes("--toy-text-min"), size);
  }
});

Deno.test("the sheet is added once and removed again", () => {
  const document = new FakeUiDocument();
  const remove = mountLocalCoopCss(document);
  const again = mountLocalCoopCss(document);
  assertEquals(document.querySelectorAll(SHEET).length, 1);
  again();
  assertEquals(document.querySelectorAll(SHEET).length, 1, "the second mount owns nothing");
  remove();
  assertEquals(document.querySelectorAll(SHEET).length, 0);
});

Deno.test("a co-op Game adds the sheet while it runs; a single-Player Game never does", async () => {
  const coopDocument = new FakeUiDocument();
  const coop = createGame({
    headless: true,
    level,
    ui: { document: coopDocument },
    localPlayers: { max: 2 },
  });
  await coop.start();
  assertEquals(coopDocument.querySelectorAll(SHEET).length, 1);
  coop.stop();
  assertEquals(coopDocument.querySelectorAll(SHEET).length, 0);

  const soloDocument = new FakeUiDocument();
  const solo = createGame({ headless: true, level, ui: { document: soloDocument } });
  await solo.start();
  assertEquals(soloDocument.querySelectorAll(SHEET).length, 0);
  solo.stop();
});

/**
 * `<toy-icon>` and the sprite URL (M22 contract §5.2, §5.3): the markup is an `<svg>` hidden from
 * assistive technology with a `<use>` of the sprite symbol; a label makes it a labelled image; an
 * unknown name renders nothing and logs TAE2027 with the nearest name; `defineToyIcon` is a no-op
 * headless and defines the element once per registry.
 *
 * @module
 */

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { captureLogs } from "@toyart/core";
import { FakeUiDocument } from "../testing/fake_dom.ts";
import { ICON_NAMES } from "./icon_names.g.ts";
import { ICON_SPRITE_URL, iconHref } from "./icon_sprite.ts";
import { isIconName, nearestIconName } from "./icon_check.ts";
import { checkToyIcon, defineToyIcon, renderToyIcon, toyIcon } from "./toy_icon_element.ts";

Deno.test("the sprite URL points at the vendored toy-icons.svg, and it holds every name", async () => {
  assert(ICON_SPRITE_URL.endsWith("/packages/ui/assets/icons/toy-icons.svg"), ICON_SPRITE_URL);
  assertEquals(iconHref("play"), `${ICON_SPRITE_URL}#toy-icon-play`);
  const sprite = await Deno.readTextFile(new URL(ICON_SPRITE_URL));
  for (const name of ICON_NAMES) assertStringIncludes(sprite, `<symbol id="toy-icon-${name}"`);
});

Deno.test("toyIcon renders an aria-hidden svg with a <use> of the symbol", () => {
  const document = new FakeUiDocument();
  const icon = toyIcon(document, "settings");
  assertEquals(icon.tagName.toLowerCase(), "toy-icon");
  assertEquals(icon.getAttribute("name"), "settings");
  assertEquals(icon.getAttribute("aria-hidden"), "true");
  const svg = icon.querySelector("svg")!;
  assertEquals(svg.getAttribute("aria-hidden"), "true");
  assertEquals(svg.getAttribute("focusable"), "false");
  assertEquals(svg.querySelector("use")!.getAttribute("href"), iconHref("settings"));
});

Deno.test("a label makes it role=img with that aria-label", () => {
  const document = new FakeUiDocument();
  const icon = toyIcon(document, "pause", { label: "Pause" });
  assertEquals(icon.getAttribute("role"), "img");
  assertEquals(icon.getAttribute("aria-label"), "Pause");
  assertEquals(icon.getAttribute("aria-hidden"), null);
});

Deno.test("an unknown name renders nothing and logs TAE2027 once with the nearest name", async () => {
  const document = new FakeUiDocument();
  const element = document.createElement("toy-icon");
  element.setAttribute("name", "setings");
  const logs = captureLogs();
  renderToyIcon(element, document, "setings", null);
  assertEquals(await checkToyIcon(element, "setings"), false);
  assertEquals(element.childNodes.length, 0);
  assertEquals(await checkToyIcon(element, "setings"), false);
  logs.dispose();
  assertEquals(logs.records.map((record) => record.code), ["TAE2027"]);
  assertEquals(nearestIconName("setings"), "settings");
  assertEquals(nearestIconName("zzzzzzzzzz"), null);
  assert(isIconName("kit-brush"));
  assert(!isIconName("nope"));
});

Deno.test("a name that is not kebab-case never reaches the <use href>", () => {
  const document = new FakeUiDocument();
  const element = document.createElement("toy-icon");
  for (const name of ['play" onload="x', "../evil", "Play", "a b", "play-"]) {
    renderToyIcon(element, document, name, null);
    assertEquals(element.childNodes.length, 0, name);
  }
  renderToyIcon(element, document, "kit-brush", null);
  assertEquals(element.querySelector("use")!.getAttribute("href"), iconHref("kit-brush"));
});

Deno.test("toyIcon checks its name lazily: a known icon keeps its <use>", async () => {
  const document = new FakeUiDocument();
  const icon = toyIcon(document, "play");
  assertEquals(await checkToyIcon(icon, "play"), true);
  assertEquals(icon.querySelector("use")!.getAttribute("href"), iconHref("play"));
});

Deno.test("defineToyIcon does nothing headless and defines the element once per registry", () => {
  defineToyIcon(); // Deno: no HTMLElement, no customElements
  const defined: string[] = [];
  class FakeBase {}
  const registry = {
    get: (name: string) => defined.includes(name) ? FakeBase : undefined,
    define: (name: string) => void defined.push(name),
  } as unknown as CustomElementRegistry;
  const win = { customElements: registry, HTMLElement: FakeBase as unknown as typeof HTMLElement };
  defineToyIcon(win);
  defineToyIcon(win);
  assertEquals(defined, ["toy-icon"]);
});

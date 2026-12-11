/**
 * `ui.fonts` (M22 contract §4.2–§4.4): the roles insert their family's `@font-face` rules once with
 * the fallback face, preload links for the Latin files, the Work Queue counts loads in flight, a
 * failed file logs TAE2026 once and stays listed in `failed`, Studio roles load their own table
 * (by default the one the Studio Theme registers, never an import of `ui_fonts.ts`),
 * the readable role follows `readableFont`, and headless `load` resolves at once.
 *
 * @module
 */

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { captureLogs } from "@toyart/core";
import { PLAYER_FONT_FILES } from "./font_faces.g.ts";
import { fontStack } from "./font_families.ts";
import { STUDIO_FONT_FILES } from "./studio_font_faces.g.ts";
import { studioThemeCss } from "../theme/studio_theme.ts";
import {
  createUiFonts,
  type FontDocument,
  type FontFaceSetLike,
  registerStudioFontFiles,
} from "./ui_fonts.ts";

interface FakeHeadElement {
  readonly tag: string;
  readonly attributes: Map<string, string>;
  textContent: string | null;
  setAttribute(name: string, value: string): void;
  remove(): void;
}

/** A document with a head and a scripted `document.fonts`. */
function fakeDocument(options: { readonly fail?: boolean } = {}) {
  const head: FakeHeadElement[] = [];
  const requests: string[] = [];
  const releases: (() => void)[] = [];
  const fonts: FontFaceSetLike = {
    load(font) {
      requests.push(font);
      return new Promise((resolve, reject) => {
        releases.push(() => options.fail ? reject(new Error("NetworkError")) : resolve([]));
      });
    },
    check: (font) => requests.includes(font),
  };
  const document: FontDocument = {
    head: { append: (node: never) => void head.push(node as FakeHeadElement) },
    createElement(tag: string): FakeHeadElement {
      const attributes = new Map<string, string>();
      const element: FakeHeadElement = {
        tag,
        attributes,
        textContent: null,
        setAttribute: (name, value) => void attributes.set(name, value),
        remove: () => {
          const index = head.indexOf(element);
          if (index >= 0) head.splice(index, 1);
        },
      };
      return element;
    },
    fonts,
  };
  const releaseAll = async () => {
    while (releases.length > 0) releases.shift()!();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return { document, head, requests, releaseAll };
}

Deno.test("headless: load resolves at once, check is false, nothing pending", async () => {
  const part = createUiFonts({ document: null, readableFont: () => false });
  await part.fonts.load(["display", "body", "readable"]);
  assertEquals(part.fonts.check("display"), false);
  assertEquals(part.queue.name, "fonts");
  assertEquals(part.queue.pending(), 0);
  assertEquals(part.fonts.failed, []);
});

Deno.test("display and body insert Nunito once, preload its Latin file and count the load", async () => {
  const fake = fakeDocument();
  const part = createUiFonts({ document: fake.document, readableFont: () => false });
  const loading = part.fonts.load(["display", "body"]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assertEquals(part.queue.pending(), 1, "one family in flight");
  assertEquals(fake.requests, ['16px "Nunito"']);
  const styles = fake.head.filter((element) => element.tag === "style");
  assertEquals(styles.length, 1);
  assertEquals(styles[0].attributes.get("data-toyart-fonts"), "Nunito");
  const css = styles[0].textContent!;
  assertStringIncludes(css, '@font-face { font-family: "Nunito Fallback"; src: local("Arial")');
  assertStringIncludes(css, "size-adjust: 98.1%;");
  assertStringIncludes(css, "font-display: swap;");
  const nunito = PLAYER_FONT_FILES.filter((file) => file.family === "Nunito");
  for (const file of nunito) assertStringIncludes(css, `unicode-range: ${file.unicodeRange};`);
  const links = fake.head.filter((element) => element.tag === "link");
  assertEquals(links.map((link) => link.attributes.get("href")), [nunito[0].url]);
  assertEquals(links[0].attributes.get("rel"), "preload");
  assertEquals(links[0].attributes.get("as"), "font");
  assertEquals(links[0].attributes.get("type"), "font/woff2");
  assertEquals(links[0].attributes.get("crossorigin"), "");
  const idle = part.queue.whenIdle();
  await fake.releaseAll();
  await loading;
  await idle;
  assertEquals(part.queue.pending(), 0);
  assertEquals(part.queue.completed(), 1);
  assert(part.fonts.check("display"));
  assertEquals(part.fonts.check("readable"), false, "readable was not loaded");
  await part.fonts.load(["body"]);
  assertEquals(fake.head.length, 2, "loading again inserts nothing");
});

Deno.test("a failed file logs TAE2026 once, keeps the fallback and lists the file", async () => {
  const fake = fakeDocument({ fail: true });
  const part = createUiFonts({ document: fake.document, readableFont: () => false });
  const logs = captureLogs();
  const loading = part.fonts.load(["display"]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await fake.releaseAll();
  await loading;
  await part.fonts.load(["body"]);
  logs.dispose();
  assertEquals(logs.records.map((record) => record.code), ["TAE2026"]);
  assertEquals(part.fonts.failed, [PLAYER_FONT_FILES[0].url]);
  assertEquals(part.queue.pending(), 0);
});

Deno.test("Studio roles load their own file table; readable follows readableFont", async () => {
  const fake = fakeDocument();
  let readable = false;
  let studioImports = 0;
  const part = createUiFonts({
    document: fake.document,
    readableFont: () => readable,
    studioFiles: () => {
      studioImports += 1;
      return Promise.resolve(STUDIO_FONT_FILES);
    },
  });
  const loading = part.fonts.load(["ui", "mono"]);
  part.write!();
  assertEquals(fake.requests.length, 0, "readable is off");
  readable = true;
  part.write!();
  part.write!();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assertEquals(studioImports, 2);
  assertEquals(
    [...fake.requests].sort(),
    ['16px "Atkinson Hyperlegible Next"', '16px "Inter"', '16px "JetBrains Mono"'],
  );
  await fake.releaseAll();
  await loading;
  assertEquals(part.queue.completed(), 3);
});

Deno.test("Studio roles: check answers after load, a failed Studio file logs TAE2026", async () => {
  const fake = fakeDocument({ fail: true });
  const part = createUiFonts({
    document: fake.document,
    readableFont: () => false,
    studioFiles: () => Promise.resolve(STUDIO_FONT_FILES),
  });
  assertEquals(part.fonts.check("ui"), false, "not loaded yet");
  const logs = captureLogs();
  const loading = part.fonts.load(["ui", "mono"]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assertEquals(part.queue.pending(), 2, "both Studio families count in the fonts Work Queue");
  await fake.releaseAll();
  await loading;
  logs.dispose();
  assert(part.fonts.check("ui"));
  assert(part.fonts.check("mono"));
  const preloads = STUDIO_FONT_FILES.filter((file) => file.preload).map((file) => file.url);
  assertEquals([...part.fonts.failed].sort(), [...preloads].sort());
  assertEquals(logs.records.map((record) => record.code), preloads.map(() => "TAE2026" as const));
});

Deno.test("dispose removes the inserted rules and preloads; a later load inserts nothing", async () => {
  const fake = fakeDocument();
  const part = createUiFonts({ document: fake.document, readableFont: () => false });
  const loading = part.fonts.load(["display"]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert(fake.head.length > 0);
  await fake.releaseAll();
  await loading;
  part.dispose!();
  assertEquals(fake.head, [], "the host page keeps nothing of a stopped Game");
  const late = part.fonts.load(["readable"]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assertEquals(fake.head, [], "a load after dispose inserts nothing");
  await fake.releaseAll();
  await late;
});

Deno.test("the stacks name the family, its fallback face and system fonts (§4.2)", () => {
  assertEquals(fontStack("display"), '"Nunito", "Nunito Fallback", system-ui, sans-serif');
  assertEquals(
    fontStack("readable"),
    '"Atkinson Hyperlegible Next", "Atkinson Hyperlegible Next Fallback", system-ui, sans-serif',
  );
  assertEquals(fontStack("ui"), '"Inter", "Inter Fallback", system-ui, sans-serif');
  assertEquals(
    fontStack("mono"),
    '"JetBrains Mono", "JetBrains Mono Fallback", ui-monospace, monospace',
  );
});

/** Preload links of `head` whose file is a Studio font. */
function studioPreloads(head: readonly FakeHeadElement[]): number {
  return head.filter((element) =>
    element.tag === "link" &&
    STUDIO_FONT_FILES.some((file) => file.url === element.attributes.get("href"))
  ).length;
}

Deno.test("Studio roles use the table the Studio Theme registered, no import (§2.3)", async () => {
  registerStudioFontFiles([]);
  const before = fakeDocument();
  const plain = createUiFonts({ document: before.document, readableFont: () => false });
  const loadingPlain = plain.fonts.load(["ui", "mono"]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await before.releaseAll();
  await loadingPlain;
  assertEquals(studioPreloads(before.head), 0, "no Studio files before the Studio Theme");

  studioThemeCss();
  const after = fakeDocument();
  const studio = createUiFonts({ document: after.document, readableFont: () => false });
  const loadingStudio = studio.fonts.load(["ui", "mono"]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await after.releaseAll();
  await loadingStudio;
  assertEquals(
    studioPreloads(after.head),
    STUDIO_FONT_FILES.filter((file) => file.preload).length,
  );
});

Deno.test("ui_fonts.ts never imports the Studio file table (no Inter in plain builds)", async () => {
  const source = await Deno.readTextFile(new URL("./ui_fonts.ts", import.meta.url));
  assert(!source.includes('import("./studio_font_faces'), "a dynamic Studio font import");
  assert(!source.includes('from "./studio_font_faces'), "a static Studio font import");
});

Deno.test("the main entry leaves the Studio Theme to @toyart/ui/studio (its fonts are emitted)", async () => {
  // A bundler emits the `new URL(..., import.meta.url)` files of every module in the graph, even
  // one tree-shaking drops, so the Studio Theme must not be reachable from `@toyart/ui` at all.
  const main = await Deno.readTextFile(new URL("../../mod.ts", import.meta.url));
  assert(!main.includes("studio_theme"), "mod.ts re-exports the Studio Theme");
  const studio = await import("../../studio.ts");
  assertEquals(typeof studio.studioThemeCss, "function");
});

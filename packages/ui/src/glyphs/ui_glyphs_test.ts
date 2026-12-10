import { assertEquals, assertRejects } from "@std/assert";
import { createGame } from "@toyart/engine";
import { createTestUi, uiModulesLoaded } from "../testing/ui_test_kit.ts";

Deno.test("accessible labels: visible key labels, engine.keycap and engine.control names", async () => {
  const { game, ui } = createTestUi({ document: null });
  const glyphs = ui.glyphs;
  assertEquals(glyphs.label("KeyE"), "E");
  assertEquals(glyphs.label("Space"), "Space");
  assertEquals(glyphs.label("ArrowUp"), "Up arrow");
  assertEquals(glyphs.label("Gamepad.South"), "bottom face button");
  assertEquals(glyphs.label("Gamepad.Start"), "Start button");
  assertEquals(glyphs.label("Arrows"), "arrow keys");
  assertEquals(glyphs.label("WASD"), "W A S D");
  assertEquals(
    glyphs.label({ composite: "2d", up: "KeyI", down: "KeyK", left: "KeyJ", right: "KeyL" }),
    "I K J L",
  );
  assertEquals(glyphs.label({ composite: "1d", negative: "Minus", positive: "Equal" }), "- =");
  glyphs.gamepadStyle = "numbered";
  assertEquals(glyphs.label("Gamepad.North"), "button 4");
  ui.localization.setLocale("de");
  await uiModulesLoaded(ui); // the German engine table loads on demand (M22 §2.3)
  assertEquals(glyphs.label("Gamepad.North"), "Taste 4");
  glyphs.gamepadStyle = "position";
  assertEquals(glyphs.label("Gamepad.South"), "untere Aktionstaste");
  assertEquals(glyphs.label("Space"), "Leertaste");
  game.stop();
});

Deno.test("describe localizes named keycaps and keeps the engine shapes otherwise", async () => {
  const { game, ui } = createTestUi({ document: null });
  ui.localization.setLocale("de");
  await uiModulesLoaded(ui);
  assertEquals(ui.glyphs.describe("Enter"), { kind: "key", label: "Eingabetaste" });
  assertEquals(ui.glyphs.describe("KeyE"), { kind: "key", label: "E" });
  assertEquals(ui.glyphs.describe("Gamepad.West"), { kind: "face", position: "west" });
  game.stop();
});

Deno.test("version bumps when the gamepad style changes", () => {
  const { game, ui } = createTestUi({ document: null });
  const before = ui.glyphs.version;
  ui.glyphs.gamepadStyle = "position";
  assertEquals(ui.glyphs.version, before);
  ui.glyphs.gamepadStyle = "numbered";
  assertEquals(ui.glyphs.version, before + 1);
  game.stop();
});

function feltSet(label: string): string {
  return JSON.stringify({
    type: "glyphSet",
    formatVersion: 1,
    id: "data.glyphs-felt",
    glyphs: { KeyE: { kind: "key", label }, "Gamepad.South": { kind: "text", label: "Hop" } },
  });
}

function gameWithSet(files: Map<string, string>) {
  const manifest = (hash: string) => ({
    type: "assetManifest" as const,
    formatVersion: 3 as const,
    importer: 1,
    assets: {
      "data.glyphs-felt": {
        type: "data" as const,
        file: "glyphs/felt.glyphs.json",
        hash,
        size: 1,
        deps: [],
      },
      "data.strings-en": {
        type: "data" as const,
        file: "strings/en.strings.json",
        hash,
        size: 1,
        deps: [],
      },
    },
  });
  const game = createGame({
    headless: true,
    assets: {
      manifest: manifest(`sha256-${"0".repeat(64)}`),
      verifyHashes: false,
      source: {
        description: "test memory",
        fetch(file) {
          const text = files.get(file);
          if (text === undefined) return Promise.reject(new Error(`no file ${file}`));
          return Promise.resolve(new TextEncoder().encode(text).buffer as ArrayBuffer);
        },
      },
    },
  });
  return { game, manifest };
}

Deno.test("use() activates a Glyph Set; its entries win; hot reload and use(null) bump the version", async () => {
  const files = new Map([
    ["glyphs/felt.glyphs.json", feltSet("E")],
    [
      "strings/en.strings.json",
      JSON.stringify({
        type: "stringTable",
        formatVersion: 1,
        id: "data.strings-en",
        locale: "en",
        strings: {},
      }),
    ],
  ]);
  const { game, manifest } = gameWithSet(files);
  const glyphs = game.ui.glyphs;
  await game.world.resource("assets").ready;
  const start = glyphs.version;
  await glyphs.use("data.glyphs-felt");
  assertEquals(glyphs.set, "data.glyphs-felt");
  assertEquals(glyphs.version, start + 1);
  assertEquals(glyphs.describe("Gamepad.South"), { kind: "text", label: "Hop" });
  assertEquals(glyphs.describe("Gamepad.East"), { kind: "face", position: "east" });

  files.set("glyphs/felt.glyphs.json", feltSet("F"));
  game.world.resource("assets").setManifest(manifest(`sha256-${"1".repeat(64)}`));
  for (let i = 0; i < 20 && glyphs.version === start + 1; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  assertEquals(glyphs.describe("KeyE"), { kind: "key", label: "F" });
  assertEquals(glyphs.version, start + 2);

  await glyphs.use(null);
  assertEquals(glyphs.set, null);
  assertEquals(glyphs.describe("Gamepad.South"), { kind: "face", position: "south" });
  assertEquals(glyphs.version, start + 3);

  await assertRejects(() => glyphs.use("data.strings-en"));
  game.stop();
});

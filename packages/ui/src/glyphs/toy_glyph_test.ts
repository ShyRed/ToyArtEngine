import { assert, assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import type { HeadlessGame } from "@toyart/engine";
import { FakeUiDocument, type FakeUiElement } from "../testing/fake_dom.ts";
import { createTestUi, uiModulesLoaded } from "../testing/ui_test_kit.ts";
import { bindGlyph, type GlyphAttributes } from "./bind_glyph.ts";
import { runtimeForElement } from "./toy_glyph_element.ts";

/** The adapter-facing members of the input runtime that a fake gamepad uses. */
interface DeviceSeams {
  addPoller(poll: () => void): () => void;
  noteDevice(device: "keyboardMouse" | "gamepad" | "touch"): void;
  setButton(id: string, down: boolean): void;
}

function seams(game: HeadlessGame): DeviceSeams {
  return game.world.resource("input") as unknown as DeviceSeams;
}

function attributes(partial: Partial<GlyphAttributes>): GlyphAttributes {
  return { action: null, control: null, device: null, label: null, ...partial };
}

function glyphElement(document: FakeUiDocument): FakeUiElement {
  return document.createElement("toy-glyph");
}

function codes(records: readonly { code?: string }[]): string[] {
  return records.flatMap((record) => record.code?.startsWith("TAE95") ? [record.code] : []);
}

Deno.test("switches from the keyboard to the gamepad Glyph in the flush of that Frame (exit criterion 4)", () => {
  const { game, ui, document } = createTestUi();
  const element = glyphElement(document!);
  ui.mount("bottom", element);
  bindGlyph(ui, element, attributes({ action: "jump" }));
  game.step(1);
  assertEquals(element.getAttribute("data-device"), "keyboardMouse");
  assertEquals(element.getAttribute("data-control"), "Space");
  const keyboardSvg = element.firstChild;
  game.step(2);
  assertEquals(element.firstChild, keyboardSvg, "no re-render without a change");

  let armed = true;
  seams(game).addPoller(() => {
    if (!armed) return;
    armed = false;
    seams(game).noteDevice("gamepad");
    seams(game).setButton("Gamepad.South", true);
  });
  game.step(1);
  assertEquals(element.getAttribute("data-device"), "gamepad");
  assertEquals(element.getAttribute("data-control"), "Gamepad.South");
  const gamepadSvg = element.firstChild;
  assert(gamepadSvg !== keyboardSvg, "re-rendered in this Frame's flush");
  game.step(2);
  assertEquals(element.firstChild, gamepadSvg, "rendered once");
  game.stop();
});

Deno.test("label full, control and none set the accessible name", async () => {
  const { game, ui, document } = createTestUi();
  const full = glyphElement(document!);
  const control = glyphElement(document!);
  const none = glyphElement(document!);
  for (const element of [full, control, none]) ui.mount("bottom", element);
  bindGlyph(ui, full, attributes({ action: "jump" }));
  bindGlyph(ui, control, attributes({ action: "jump", label: "control" }));
  bindGlyph(ui, none, attributes({ action: "jump", label: "none" }));
  game.step(1);
  assertEquals(full.getAttribute("role"), "img");
  assertEquals(full.getAttribute("aria-label"), "Jump: Space");
  assertEquals(control.getAttribute("aria-label"), "Space");
  assertEquals(control.getAttribute("role"), "img");
  assertEquals(none.getAttribute("aria-hidden"), "true");
  assertEquals(none.getAttribute("role"), null);
  assertEquals(none.getAttribute("aria-label"), null);
  assertEquals(
    full.firstChild !== null && (full.firstChild as FakeUiElement).getAttribute("aria-hidden"),
    "true",
  );
  ui.localization.setLocale("de");
  await uiModulesLoaded(ui);
  game.step(1);
  assertEquals(full.getAttribute("aria-label"), "Springen: Leertaste");
  game.stop();
});

Deno.test("Game action names come from action.<name> before engine.action.<name>", () => {
  const { game, ui, document } = createTestUi();
  ui.localization.addTable({
    type: "stringTable",
    formatVersion: 1,
    id: "data.strings-en",
    locale: "en",
    strings: { "action.jump": "Hop" },
  });
  const element = glyphElement(document!);
  ui.mount("bottom", element);
  bindGlyph(ui, element, attributes({ action: "jump" }));
  game.step(1);
  assertEquals(element.getAttribute("aria-label"), "Hop: Space");
  game.stop();
});

Deno.test("an unbound target shows ? and logs TAE9506 once per target and device", () => {
  const { game, ui, document } = createTestUi();
  game.world.resource("input").bindings.set("dash", ["ShiftLeft"]);
  const logs = captureLogs();
  const a = glyphElement(document!);
  const b = glyphElement(document!);
  ui.mount("bottom", a);
  ui.mount("bottom", b);
  bindGlyph(ui, a, attributes({ action: "dash", device: "gamepad" }));
  bindGlyph(ui, b, attributes({ action: "dash", device: "gamepad" }));
  game.step(2);
  logs.dispose();
  assertEquals(codes(logs.records), ["TAE9506"]);
  assertEquals(a.getAttribute("data-control"), null);
  assertEquals(a.getAttribute("aria-label"), "Dash: not bound");
  assertEquals(a.hasAttribute("hidden"), false);
  assert(a.querySelector("text")!.textContent === "?");
  game.stop();
});

Deno.test("on touch a target without a Touch Binding hides silently", () => {
  const { game, ui, document } = createTestUi();
  const logs = captureLogs();
  const element = glyphElement(document!);
  ui.mount("bottom", element);
  bindGlyph(ui, element, attributes({ action: "dash", device: "touch" }));
  game.step(1);
  logs.dispose();
  assertEquals(codes(logs.records), []);
  assertEquals(element.hasAttribute("hidden"), true);
  assertEquals(element.firstChild, null);
  assertEquals(element.getAttribute("data-device"), "touch");
  game.stop();
});

Deno.test("outside an Overlay: the control attribute's default Glyph and TAE9507 once per element", () => {
  const document = new FakeUiDocument();
  const element = glyphElement(document);
  document.body.append(element);
  const logs = captureLogs();
  assertEquals(runtimeForElement(element), null);
  const binding = bindGlyph(null, element, attributes({ control: "KeyE" }));
  bindGlyph(null, element, attributes({ control: "KeyE" }));
  logs.dispose();
  assertEquals(codes(logs.records), ["TAE9507"]);
  assertEquals(element.getAttribute("data-control"), "KeyE");
  assertEquals(element.getAttribute("aria-label"), "E");
  binding.update(attributes({}));
  assertEquals(element.hasAttribute("hidden"), true);
});

Deno.test("two runtimes keep separate Glyph devices (I8)", () => {
  const one = createTestUi();
  const two = createTestUi();
  const a = glyphElement(one.document!);
  const b = glyphElement(two.document!);
  one.ui.mount("bottom", a);
  two.ui.mount("bottom", b);
  assertEquals(runtimeForElement(a), one.ui);
  assertEquals(runtimeForElement(b), two.ui);
  bindGlyph(runtimeForElement(a), a, attributes({ action: "jump" }));
  bindGlyph(runtimeForElement(b), b, attributes({ action: "jump" }));
  seams(one.game).noteDevice("gamepad");
  one.game.step(1);
  two.game.step(1);
  assertEquals(a.getAttribute("data-device"), "gamepad");
  assertEquals(b.getAttribute("data-device"), "keyboardMouse");
  one.game.stop();
  two.game.stop();
});

Deno.test("attribute updates and the numbered style re-render in the next flush", () => {
  const { game, ui, document } = createTestUi();
  const element = glyphElement(document!);
  ui.mount("bottom", element);
  const binding = bindGlyph(ui, element, attributes({ action: "jump", label: "control" }));
  game.step(1);
  binding.update(attributes({ action: "jump", device: "gamepad", label: "control" }));
  game.step(1);
  assertEquals(element.getAttribute("aria-label"), "bottom face button");
  ui.glyphs.gamepadStyle = "numbered";
  game.step(1);
  assertEquals(element.getAttribute("aria-label"), "button 1");
  binding.dispose();
  ui.glyphs.gamepadStyle = "position";
  game.step(1);
  assertEquals(element.getAttribute("aria-label"), "button 1", "disposed: no more renders");
  game.stop();
});

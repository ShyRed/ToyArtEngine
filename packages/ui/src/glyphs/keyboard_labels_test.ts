import { assertEquals } from "@std/assert";
import { FakeUiDocument } from "../testing/fake_dom.ts";
import { createTestUi } from "../testing/ui_test_kit.ts";
import {
  codeLabel,
  KeyboardLabels,
  type KeyboardLayoutMapLike,
  type KeyboardLike,
  type LayoutHost,
  layoutLabel,
} from "./keyboard_labels.ts";

/** AZERTY as real Chromium reports it: produced characters, lowercase letters. */
const AZERTY: Record<string, string> = {
  KeyQ: "a",
  KeyA: "q",
  KeyW: "z",
  KeyZ: "w",
  KeyM: ",",
  Semicolon: "m",
  Digit1: "&",
};

/** A fake `navigator.keyboard` plus window with event dispatch. */
class FakeLayoutHost implements LayoutHost {
  map: Record<string, string> = {};
  reject = false;
  queries = 0;
  readonly #listeners = new Map<string, Set<() => void>>();
  readonly navigator: { readonly keyboard: KeyboardLike };

  constructor() {
    const listen = (type: string, listener: () => void) => {
      if (!this.#listeners.has(type)) this.#listeners.set(type, new Set());
      this.#listeners.get(type)!.add(listener);
    };
    const unlisten = (type: string, listener: () => void) =>
      this.#listeners.get(type)?.delete(listener);
    this.navigator = {
      keyboard: {
        getLayoutMap: (): Promise<KeyboardLayoutMapLike> => {
          this.queries += 1;
          if (this.reject) return Promise.reject(new Error("not allowed"));
          const snapshot = new Map(Object.entries(this.map));
          return Promise.resolve(snapshot);
        },
        addEventListener: (type, listener) => listen(type, listener),
        removeEventListener: (type, listener) => unlisten(type, listener),
      },
    };
    this.addEventListener = (type, listener) => listen(type, listener);
    this.removeEventListener = (type, listener) => unlisten(type, listener);
  }

  addEventListener: NonNullable<LayoutHost["addEventListener"]>;
  removeEventListener: NonNullable<LayoutHost["removeEventListener"]>;

  dispatch(type: string): void {
    for (const listener of this.#listeners.get(type) ?? []) listener();
  }

  listenerCount(): number {
    let count = 0;
    for (const set of this.#listeners.values()) count += set.size;
    return count;
  }
}

/** Waits for pending promise callbacks (the layout map resolves asynchronously). */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

Deno.test("code labels: the code's character, letters uppercased with the locale", () => {
  assertEquals(codeLabel("KeyE", "en"), "E");
  assertEquals(codeLabel("Digit1", "en"), "1");
  assertEquals(codeLabel("BracketLeft", "en"), "[");
  assertEquals(layoutLabel("k", "en"), "K");
  assertEquals(layoutLabel("i", "tr"), "İ", "uppercasing uses the explicit locale");
  assertEquals(layoutLabel("ü", "de"), "Ü");
  assertEquals(layoutLabel("&", "fr"), "&");
});

Deno.test("an AZERTY layout map relabels keys: KeyQ shows A, lowercase input is uppercased", async () => {
  const host = new FakeLayoutHost();
  host.map = AZERTY;
  let changes = 0;
  const labels = new KeyboardLabels(() => changes++);
  await labels.attach(host);
  assertEquals(labels.label("KeyQ", "fr"), "A");
  assertEquals(labels.label("KeyW", "fr"), "Z");
  assertEquals(labels.label("Semicolon", "fr"), "M");
  assertEquals(labels.label("Digit1", "fr"), "&");
  assertEquals(labels.label("KeyE", "fr"), "E", "codes missing in the map keep the code label");
  assertEquals(changes, 1);
});

Deno.test("onChange runs only when a label actually changed", async () => {
  const host = new FakeLayoutHost();
  host.map = AZERTY;
  let changes = 0;
  const labels = new KeyboardLabels(() => changes++);
  await labels.attach(host);
  await labels.refresh();
  assertEquals(changes, 1);
  host.map = { ...AZERTY, KeyQ: "b" };
  await labels.refresh();
  assertEquals(changes, 2);
  assertEquals(labels.label("KeyQ", "en"), "B");
});

Deno.test("a rejecting map or a missing API falls back to code labels silently", async () => {
  const host = new FakeLayoutHost();
  host.reject = true;
  let changes = 0;
  const labels = new KeyboardLabels(() => changes++);
  await labels.attach(host);
  assertEquals(labels.label("KeyQ", "en"), "Q");
  await labels.attach({});
  await labels.attach(null);
  assertEquals(changes, 0);
  assertEquals(labels.label("KeyQ", "en"), "Q");
});

Deno.test("window focus and layoutchange query the map again; detach stops listening", async () => {
  const host = new FakeLayoutHost();
  const labels = new KeyboardLabels(() => {});
  await labels.attach(host);
  assertEquals(host.queries, 1);
  host.dispatch("focus");
  host.dispatch("layoutchange");
  await settle();
  assertEquals(host.queries, 3);
  labels.detach();
  assertEquals(host.listenerCount(), 0);
});

Deno.test("ui.glyphs follows the Overlay window's layout map and bumps its version", async () => {
  const host = new FakeLayoutHost();
  host.map = AZERTY;
  const document = new FakeUiDocument();
  (document as unknown as { defaultView: LayoutHost }).defaultView = host;
  const { game, ui } = createTestUi({ document });
  const before = ui.glyphs.version;
  await settle();
  assertEquals(ui.glyphs.version, before + 1);
  assertEquals(ui.glyphs.label("KeyQ"), "A");
  assertEquals(ui.glyphs.label("WASD"), "Z Q S D");
  assertEquals(ui.glyphs.describe("KeyQ"), { kind: "key", label: "A" });
  game.stop();
});

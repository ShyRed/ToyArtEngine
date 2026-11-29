import { assert, assertEquals } from "@std/assert";
import type { InputOptions } from "../default_bindings.ts";
import { attachKeyboard } from "../devices/keyboard.ts";
import { createTestInput, FakeEventTarget } from "../testing/fakes.ts";
import { activeContexts, bindingControls } from "./control_routing.ts";

/** Options with Game-defined names (the type maps are not augmented in these tests). */
function options(value: unknown): InputOptions {
  return value as InputOptions;
}

/** The §18.10 pattern: a pass-through prompt that claims Space and the south button. */
const PROMPT = options({
  actions: { accept: ["Space", "Gamepad.South"] },
  contexts: { prompt: { actions: ["accept"], below: "pass" } },
});

Deno.test("routing: bindingControls splits composites into keys; activeContexts stops at a block", () => {
  assertEquals(bindingControls("WASD"), ["KeyW", "KeyS", "KeyA", "KeyD"]);
  assertEquals(bindingControls({ composite: "1d", negative: "Minus", positive: "Equal" }), [
    "Minus",
    "Equal",
  ]);
  assertEquals(bindingControls("Gamepad.LeftStick"), ["Gamepad.LeftStick"]);
  const below = (name: string) =>
    ({ prompt: "pass", menu: "block" } as Record<string, string>)[name];
  const definition = (name: string) =>
    ({ below: below(name) ?? "block" }) as unknown as ReturnType<
      Parameters<typeof activeContexts>[1]
    >;
  assertEquals(activeContexts(["gameplay", "prompt"], definition), ["prompt", "gameplay"]);
  assertEquals(activeContexts(["gameplay", "prompt", "menu"], definition), ["menu"]);
  assertEquals(activeContexts(["gameplay", "menu", "prompt", "prompt"], definition), [
    "prompt",
    "menu",
  ]);
});

Deno.test("routing: a block context hides every lower Binding", () => {
  const t = createTestInput();
  const { input } = t;
  input.contexts.push("menu");
  input.setButton("Space", true);
  input.setButton("KeyW", true);
  t.frame(1, () => {
    assert(input.pressed("menuConfirm"));
    assert(input.pressed("menuUp"));
    assertEquals(input.held("jump"), false);
    assertEquals(input.axis("move"), { x: 0, y: 0 });
  });
});

Deno.test("routing (§18.10): a pass prompt claims Space; movement stays live; held Space is suppressed", () => {
  const t = createTestInput(PROMPT);
  const { input } = t;
  input.setButton("Space", true);
  t.frame(1);
  const release = input.contexts.push("prompt");
  input.setButton("KeyD", true);
  t.frame(1, () => {
    assertEquals(input.held("accept" as never), false, "Space was down at the push");
    assertEquals(input.held("jump"), false);
    assertEquals(input.axis("move"), { x: 1, y: 0 }, "gameplay stays active below");
  });
  input.setButton("Space", false);
  input.setButton("Space", true);
  t.frame(1, () => {
    assert(input.pressed("accept" as never));
    assertEquals(input.pressed("jump"), false, "jump never sees the claimed Space");
  });
  release();
  input.setButton("Space", false);
  input.setButton("Space", true);
  t.frame(1, () => assert(input.pressed("jump")));
});

Deno.test("routing: claims are per (Action, control): Space held + Touch.ButtonA never holds jump through Space", () => {
  const t = createTestInput(PROMPT);
  const { input } = t;
  input.contexts.push("prompt");
  input.setButton("Space", true);
  t.frame(1, () => assert(input.held("accept" as never)));
  input.setButton("Touch.ButtonA", true);
  t.frame(1, () => assert(input.pressed("jump")));
  input.setButton("Touch.ButtonA", false);
  t.frame(1, () => {
    assert(input.released("jump"), "Space (claimed by prompt) does not keep jump held");
    assertEquals(input.held("jump"), false);
    assert(input.held("accept" as never));
  });
});

Deno.test("routing: one claimed key of a WASD composite leaves move driven by the other three", () => {
  const t = createTestInput(options({
    actions: { lean: ["KeyW"] },
    contexts: { peek: { actions: ["lean"], below: "pass" } },
  }));
  const { input } = t;
  input.contexts.push("peek");
  input.setButton("KeyW", true);
  t.frame(1, () => {
    assert(input.pressed("lean" as never));
    assertEquals(input.axis("move"), { x: 0, y: 0 }, "KeyW reads as up for move");
  });
  input.setButton("KeyD", true);
  t.frame(1, () => assertEquals(input.axis("move"), { x: 1, y: 0 }));
  input.setButton("KeyD", false);
  input.setButton("KeyS", true);
  t.frame(1, () => assertEquals(input.axis("move"), { x: 0, y: -1 }));
});

Deno.test("routing: a claimed stick drives only the upper context; the D-pad still moves", () => {
  const t = createTestInput(options({
    axes: { aim: { dimension: "2d", bindings: ["Gamepad.LeftStick"] } },
    contexts: { aiming: { axes: ["aim"], below: "pass" } },
  }));
  const { input } = t;
  input.contexts.push("aiming");
  input.setVector("Gamepad.LeftStick", 0.5, 0);
  t.frame(1, () => {
    assertEquals(input.axis("aim" as never), { x: 0.5, y: 0 });
    assertEquals(input.axis("move"), { x: 0, y: 0 });
  });
  input.setVector("Gamepad.DPad", 0, 1);
  t.frame(1, () => assertEquals(input.axis("move"), { x: 0, y: 1 }));
});

Deno.test("routing: the same control bound twice in one context drives both Actions", () => {
  const t = createTestInput({ actions: { jump: ["Space"], interact: ["Space"] } });
  const { input } = t;
  input.setButton("Space", true);
  t.frame(1, () => {
    assert(input.pressed("jump"));
    assert(input.pressed("interact"));
  });
});

Deno.test("routing: held gamepad buttons and sticks are suppressed until up / back in the deadzone", () => {
  const t = createTestInput();
  const { input } = t;
  input.setButton("Gamepad.South", true);
  input.setVector("Gamepad.LeftStick", 0, 0.9);
  input.setButton("Gamepad.LeftStickUp", true);
  t.frame(1);
  const release = input.contexts.push("menu");
  input.setButton("Gamepad.South", true); // the poller reports it again every Frame
  input.setVector("Gamepad.LeftStick", 0, 0.8);
  input.setButton("Gamepad.LeftStickUp", true);
  t.frame(1, () => {
    assertEquals(input.held("menuConfirm"), false);
    assertEquals(input.held("menuUp"), false);
  });
  input.setButton("Gamepad.South", false);
  input.setButton("Gamepad.LeftStickUp", false);
  input.setVector("Gamepad.LeftStick", 0, 0);
  input.setButton("Gamepad.South", true);
  input.setButton("Gamepad.LeftStickUp", true);
  t.frame(1, () => {
    assert(input.pressed("menuConfirm"));
    assert(input.pressed("menuUp"));
  });
  // Back in gameplay: the stick was held at the release, so move reads 0 until it re-centres.
  input.setVector("Gamepad.LeftStick", 0, 0.9);
  release();
  input.setVector("Gamepad.LeftStick", 0, 0.9);
  t.frame(1, () => assertEquals(input.axis("move"), { x: 0, y: 0 }));
  input.setVector("Gamepad.LeftStick", 0, 0);
  input.setVector("Gamepad.LeftStick", 0, 0.9);
  t.frame(1, () => assertEquals(input.axis("move"), { x: 0, y: 0.9 }));
});

Deno.test("routing: keys are preventDefaulted only while an active context binds them", () => {
  const t = createTestInput();
  const window = new FakeEventTarget();
  attachKeyboard(t.input, window);
  const enter = window.dispatch("keydown", { code: "Enter" });
  assertEquals(enter.defaultPrevented, false, "Enter is bound only in menu");
  window.dispatch("keyup", { code: "Enter" });
  assert(window.dispatch("keydown", { code: "Space" }).defaultPrevented);
  window.dispatch("keyup", { code: "Space" });
  t.input.contexts.push("menu");
  assert(window.dispatch("keydown", { code: "Enter" }).defaultPrevented);
  assertEquals(window.dispatch("keydown", { code: "KeyE" }).defaultPrevented, false);
});

Deno.test("routing: a rebind recompiles at once and suppresses the held control", () => {
  const t = createTestInput();
  const { input } = t;
  input.setButton("KeyK", false); // no slot yet: unbound keys are ignored
  input.setButton("KeyE", true);
  t.frame(1, () => assert(input.pressed("interact")));
  const result = input.bindings.rebind("jump", "KeyE", { onConflict: "swap" });
  assert(result.applied);
  t.frame(1, () => {
    assertEquals(input.held("jump"), false, "KeyE is suppressed until it goes up");
    assertEquals(input.held("interact"), false);
  });
  input.setButton("KeyE", false);
  input.setButton("KeyE", true);
  input.setButton("Space", true);
  t.frame(1, () => {
    assert(input.pressed("jump"));
    assert(input.pressed("interact"), "interact received Space");
  });
});

Deno.test("routing (§18.10): held W keeps driving move through a pass prompt's push and release", () => {
  const t = createTestInput(PROMPT);
  const { input } = t;
  input.setButton("KeyW", true);
  input.setButton("Space", true);
  t.frame(1, () => assertEquals(input.axis("move"), { x: 0, y: 1 }));
  const release = input.contexts.push("prompt");
  t.frame(1, () => {
    assertEquals(input.axis("move"), { x: 0, y: 1 }, "W still drives move under the prompt");
    assertEquals(input.held("accept" as never), false, "Space changed owner: suppressed");
  });
  release();
  t.frame(1, () => {
    assertEquals(input.axis("move"), { x: 0, y: 1 }, "and still after the release");
    assertEquals(input.held("jump"), false, "Space changed owner again: still suppressed");
  });
});

Deno.test("routing (§18.10): a held stick keeps driving move through a pass prompt's push and release", () => {
  const t = createTestInput(PROMPT);
  const { input } = t;
  input.setVector("Gamepad.LeftStick", 0.5, 0);
  t.frame(1, () => assertEquals(input.axis("move"), { x: 0.5, y: 0 }));
  const release = input.contexts.push("prompt");
  input.setVector("Gamepad.LeftStick", 0.5, 0);
  t.frame(1, () => assertEquals(input.axis("move"), { x: 0.5, y: 0 }));
  release();
  input.setVector("Gamepad.LeftStick", 0.5, 0);
  t.frame(1, () => assertEquals(input.axis("move"), { x: 0.5, y: 0 }));
});

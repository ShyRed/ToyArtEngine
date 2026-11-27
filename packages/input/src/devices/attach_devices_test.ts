import { assert, assertEquals, assertThrows } from "@std/assert";
import type { World } from "@toyart/core";
import {
  createTestInput,
  FakeCanvas,
  FakeEventTarget,
  FakeGamepad,
  fakeOverlay,
} from "../testing/fakes.ts";
import { attachDevices } from "./attach_devices.ts";
import type { GamepadLike } from "./device_targets.ts";

function setup(options = {}, isTouchDevice = false) {
  const t = createTestInput(options);
  const world = { resource: (_name: string) => t.input } as unknown as World;
  const keyboard = new FakeEventTarget();
  const pointer = new FakeCanvas();
  const overlay = fakeOverlay();
  const pads: (GamepadLike | null)[] = [];
  const detach = attachDevices(world, {
    keyboard,
    pointer,
    overlay: overlay as unknown as HTMLElement,
    getGamepads: () => pads,
    isTouchDevice,
  });
  return { ...t, keyboard, pointer, overlay, pads, detach };
}

Deno.test("attachDevices: keyboard, mouse, touch and gamepads all feed the input Resource", () => {
  const t = setup({ actions: { interact: ["Mouse.Left"] } });
  t.keyboard.dispatch("keydown", { code: "Space" });
  t.pointer.dispatch("pointerdown", { pointerType: "mouse", pointerId: 1, buttons: 1 });
  t.frame(1, () => {
    assert(t.input.pressed("jump"));
    assert(t.input.pressed("interact"));
  });
  t.pointer.dispatch("pointerdown", {
    pointerType: "touch",
    pointerId: 2,
    clientX: 200,
    clientY: 400,
  });
  t.pointer.dispatch("pointermove", {
    pointerType: "touch",
    pointerId: 2,
    clientX: 260,
    clientY: 400,
  });
  t.frame(1, () => assertEquals(t.input.axis("move"), { x: 1, y: 0 }));
  const pad = new FakeGamepad();
  pad.axes = [0, 0, 1, 0];
  t.pads.push(pad);
  t.frame(1, () => assertEquals(t.input.axis("look"), { x: 1, y: 0 }));
  assertEquals(t.input.device, "gamepad");
});

Deno.test("attachDevices: options reach the adapters (pointerLock, touchControls)", () => {
  const t = setup({ pointerLock: "onClick", touchControls: "on" });
  t.pointer.dispatch("pointerdown", { pointerType: "mouse", pointerId: 1, buttons: 1 });
  assertEquals(t.pointer.pointerLockRequests, 1);
  assertEquals(t.overlay.children.length, 1);
  const auto = setup({}, false);
  assertEquals(auto.overlay.children.length, 0, "auto hides the controls on non-touch devices");
  const touchDevice = setup({}, true);
  assertEquals(touchDevice.overlay.children.length, 1);
});

Deno.test("attachDevices: the touch stick moves the on-screen knob", () => {
  const t = setup({ touchControls: "on" });
  t.pointer.dispatch("pointerdown", {
    pointerType: "touch",
    pointerId: 2,
    clientX: 200,
    clientY: 400,
  });
  t.pointer.dispatch("pointermove", {
    pointerType: "touch",
    pointerId: 2,
    clientX: 260,
    clientY: 400,
  });
  assertEquals(t.overlay.find("data-toyart-touch-knob")!.style.transform, "translate(36px, 0px)");
});

Deno.test("attachDevices: detach removes every listener and DOM node and releases everything", () => {
  const t = setup({ touchControls: "on" });
  t.keyboard.dispatch("keydown", { code: "Space" });
  const pad = new FakeGamepad();
  pad.set(2, true);
  t.pads.push(pad);
  t.frame(1);
  t.detach();
  assertEquals(t.keyboard.listenerCount(), 0);
  assertEquals(t.pointer.listenerCount(), 0);
  assertEquals(t.overlay.children.length, 0);
  t.frame(1, () => {
    assert(t.input.released("jump"));
    assert(t.input.released("interact"));
  });
  t.detach();
});

Deno.test("attachDevices: the World needs the Resource from createInputPlugin", () => {
  const world = { resource: () => ({}) } as unknown as World;
  const targets = {
    keyboard: new FakeEventTarget(),
    pointer: new FakeCanvas(),
    overlay: null,
    getGamepads: () => [],
    isTouchDevice: false,
  };
  assertThrows(() => attachDevices(world, targets), TypeError, "createInputPlugin");
});

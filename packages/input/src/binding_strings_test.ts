import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { type Binding, bindingDevice, formatBinding, parseBindingString } from "./bindings.ts";

Deno.test("formatBinding: plain ids unchanged, composites as 2d:/1d: strings (M05 §8.6)", () => {
  assertEquals(formatBinding("KeyK"), "KeyK");
  assertEquals(formatBinding("WASD"), "WASD");
  assertEquals(
    formatBinding({ composite: "2d", up: "KeyI", down: "KeyK", left: "KeyJ", right: "KeyL" }),
    "2d:KeyI/KeyK/KeyJ/KeyL",
  );
  assertEquals(
    formatBinding({ composite: "1d", negative: "Minus", positive: "Equal" }),
    "1d:Minus/Equal",
  );
});

Deno.test("parseBindingString is the inverse of formatBinding", () => {
  const bindings: Binding[] = [
    "Space",
    "Gamepad.DPadUp",
    "Gamepad.LeftStickRight",
    "NumpadEnter",
    "Touch.ButtonA",
    { composite: "2d", up: "KeyI", down: "KeyK", left: "KeyJ", right: "KeyL" },
    { composite: "1d", negative: "KeyZ", positive: "KeyX" },
  ];
  for (const binding of bindings) assertEquals(parseBindingString(formatBinding(binding)), binding);
});

Deno.test("parseBindingString: TAE3012 with did-you-mean for anything else", () => {
  for (const text of ["Gamepad.Souht", "2d:KeyI/KeyK", "1d:Minus/Gamepad.South", "3d:a/b", ""]) {
    const error = assertThrows(() => parseBindingString(text));
    assert(isToyArtError(error, "TAE3012"), text);
  }
  const error = assertThrows(() => parseBindingString("Gamepad.Souht"));
  assert(String((error as Error).message).includes("Gamepad.South"));
});

Deno.test("bindingDevice: keys, composites and Mouse.* are keyboardMouse", () => {
  assertEquals(bindingDevice("KeyE"), "keyboardMouse");
  assertEquals(bindingDevice("Mouse.Left"), "keyboardMouse");
  assertEquals(
    bindingDevice({ composite: "1d", negative: "Minus", positive: "Equal" }),
    "keyboardMouse",
  );
  assertEquals(bindingDevice("Gamepad.DPadLeft"), "gamepad");
  assertEquals(bindingDevice("Touch.Stick"), "touch");
});

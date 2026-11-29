import { assert, assertEquals } from "@std/assert";
import { createTestInput, type FakeElement, fakeOverlay } from "../testing/fakes.ts";
import { attachTouchControls, touchControlsVisible } from "./touch_controls.ts";

function attach(mode: "auto" | "on" | "off", isTouchDevice: boolean, overlay: FakeElement | null) {
  const t = createTestInput();
  const controls = attachTouchControls(
    t.input,
    overlay as unknown as HTMLElement | null,
    mode,
    isTouchDevice,
  );
  return { ...t, controls };
}

Deno.test("touchControls: auto shows on touch devices; on always; off never", () => {
  assertEquals(touchControlsVisible("auto", true), true);
  assertEquals(touchControlsVisible("auto", false), false);
  assertEquals(touchControlsVisible("on", false), true);
  assertEquals(touchControlsVisible("off", true), false);

  const hidden = fakeOverlay();
  assertEquals(attach("auto", false, hidden).controls.visible, false);
  assertEquals(hidden.children.length, 0);
  const shown = fakeOverlay();
  assertEquals(attach("auto", true, shown).controls.visible, true);
  assertEquals(shown.children.length, 1);
  assertEquals(attach("on", true, null).controls.visible, false, "no Overlay, no controls");
});

Deno.test("touchControls: HTML in the Overlay that lets drags through to the canvas", () => {
  const overlay = fakeOverlay();
  attach("on", false, overlay);
  const root = overlay.children[0];
  assert(root.getAttribute("data-toyart-touch-controls") !== null);
  assert(root.style.cssText.includes("pointer-events:none"));
  assert(overlay.find("data-toyart-touch-stick") !== undefined);
  const a = overlay.find("data-toyart-touch-button", "A")!;
  assertEquals(a.tagName, "BUTTON");
  assertEquals(a.textContent, "A");
  assert(a.style.cssText.includes("pointer-events:auto"));
  assert(overlay.find("data-toyart-touch-button", "B") !== undefined);
});

Deno.test("touchControls: buttons hold Touch.ButtonA/B while any finger is on them", () => {
  const overlay = fakeOverlay();
  const t = attach("on", false, overlay);
  const a = overlay.find("data-toyart-touch-button", "A")!;
  const b = overlay.find("data-toyart-touch-button", "B")!;
  assert(a.dispatch("pointerdown", { pointerId: 1 }).defaultPrevented);
  a.dispatch("pointerdown", { pointerId: 2 });
  t.frame(1, () => assert(t.input.pressed("jump")));
  assertEquals(t.input.device, "touch");
  a.dispatch("pointerup", { pointerId: 1 });
  t.frame(1, () => assert(t.input.held("jump"), "the second finger still holds it"));
  a.dispatch("pointerleave", { pointerId: 2 });
  t.frame(1, () => assert(t.input.released("jump")));
  b.dispatch("pointerdown", { pointerId: 3 });
  b.dispatch("pointercancel", { pointerId: 3 });
  t.frame(1, () => {
    assert(t.input.pressed("interact"));
    assert(t.input.released("interact"));
  });
});

Deno.test("touchControls: the knob shows the stick value", () => {
  const overlay = fakeOverlay();
  const t = attach("on", false, overlay);
  const knob = overlay.find("data-toyart-touch-knob")!;
  t.controls.setStick(1, 0.5, true);
  assertEquals(knob.style.transform, "translate(36px, -18px)");
  t.controls.setStick(1, 0.5, false);
  assertEquals(knob.style.transform, "translate(0px, 0px)");
});

Deno.test("touchControls: detach removes the nodes and listeners and releases held buttons", () => {
  const overlay = fakeOverlay();
  const t = attach("on", false, overlay);
  const a = overlay.find("data-toyart-touch-button", "A")!;
  a.dispatch("pointerdown", { pointerId: 1 });
  t.controls.detach();
  assertEquals(overlay.children.length, 0);
  assertEquals(a.listenerCount(), 0);
  assertEquals(t.input.isButtonDown("Touch.ButtonA"), false);
  t.controls.detach();
});

// ---------------------------------------------------------------- M05 §4.4 (UI-16)

Deno.test("touchControls: the stick and buttons sit inside the safe-area insets", () => {
  const overlay = fakeOverlay();
  attach("on", false, overlay);
  const stick = overlay.find("data-toyart-touch-stick")!;
  assert(stick.style.cssText.includes("left:calc(var(--toy-safe-left, 0px) + 24px)"));
  assert(stick.style.cssText.includes("bottom:calc(var(--toy-safe-bottom, 0px) + 24px)"));
  for (const label of ["A", "B"]) {
    const css = overlay.find("data-toyart-touch-button", label)!.style.cssText;
    assert(css.includes("right:calc(var(--toy-safe-right, 0px) + "), label);
    assert(css.includes("bottom:calc(var(--toy-safe-bottom, 0px) + "), label);
  }
});

Deno.test("touchControls: after a window blur the button is up and a fresh touch presses it again", () => {
  const overlay = fakeOverlay();
  const t = attach("on", false, overlay);
  const a = overlay.find("data-toyart-touch-button", "A")!;
  a.dispatch("pointerdown", { pointerId: 1 });
  t.frame(1, () => assert(t.input.pressed("jump")));
  t.input.releaseForBlur(); // the pointerup of finger 1 never arrives
  t.frame(1, () => assert(t.input.released("jump")));
  a.dispatch("pointerdown", { pointerId: 2 });
  t.frame(1, () => assert(t.input.pressed("jump")));
  a.dispatch("pointerup", { pointerId: 2 });
  t.frame(1, () => assert(t.input.released("jump"), "the stale finger 1 keeps nothing held"));
});

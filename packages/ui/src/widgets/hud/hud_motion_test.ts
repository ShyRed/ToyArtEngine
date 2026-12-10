/**
 * HUD motion (UI-23, M22 contract §14): the eased count-up over `HUD_COUNT_UP_S` (instant first
 * value and under reduced motion, restart from the shown value), the alternating one-shot motion
 * attribute, and the compact rule.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { FakeUiDocument } from "../../testing/fake_dom.ts";
import { CountUp, easeOutCubic, HUD_COUNT_UP_S, HudMotion, isCompactHud } from "./hud_motion.ts";

Deno.test("easeOutCubic runs 0 to 1, fast first, clamped", () => {
  assertEquals([easeOutCubic(0), easeOutCubic(1), easeOutCubic(2), easeOutCubic(-1)], [0, 1, 1, 0]);
  assert(easeOutCubic(0.5) > 0.5);
});

Deno.test("CountUp shows the first value at once and counts up to a new one over HUD_COUNT_UP_S", () => {
  const countUp = new CountUp();
  assertEquals(countUp.step(3, 0.1, false), 3);
  const seen: number[] = [];
  const frames = Math.round(HUD_COUNT_UP_S / 0.05);
  for (let i = 0; i < frames; i++) seen.push(countUp.step(13, 0.05, false));
  for (let i = 1; i < seen.length; i++) assert(seen[i] >= seen[i - 1], "never moves back");
  assert(seen[0] > 3 && seen[0] < 13, `the first Frame is between: ${seen[0]}`);
  assert(seen.every(Number.isInteger), "integer ends show whole numbers");
  assertEquals(seen.at(-1), 13);
  assertEquals(countUp.running, false);
});

Deno.test("CountUp restarts from the shown value and jumps under reduced motion", () => {
  const countUp = new CountUp(1);
  countUp.step(0, 0, false);
  const halfway = countUp.step(100, 0.5, false);
  assert(halfway > 50 && halfway < 100);
  const next = countUp.step(0, 0.25, false);
  assert(next < halfway, "a lower target counts down from the shown value");
  assertEquals(countUp.step(42, 0.016, true), 42, "instant shows the target");
  assertEquals(countUp.running, false);
});

Deno.test("HudMotion alternates -a and -b so every play restarts the CSS animation", () => {
  const document = new FakeUiDocument();
  const element = document.createElement("span");
  const motion = new HudMotion(element);
  motion.play("pulse");
  const first = element.getAttribute("data-toy-motion");
  motion.play("pulse");
  const second = element.getAttribute("data-toy-motion");
  motion.play("shake");
  assertEquals([first, second, element.getAttribute("data-toy-motion")], [
    "pulse-a",
    "pulse-b",
    "shake-a",
  ]);
  assertEquals(motion.plays, 3);
});

Deno.test("compact only above text scale 1.5 on a coarse pointer", () => {
  assertEquals(
    [isCompactHud(2, true), isCompactHud(1.5, true), isCompactHud(2, false)],
    [true, false, false],
  );
});

import { assertEquals } from "@std/assert";
import type { EaseName } from "./easing.ts";
import { EASE_NAMES } from "./easing.ts";
import { type TweenData, Tweens } from "./tweens_component.ts";

/** Compile-time equality: `Expect<Equal<A, B>>` fails to type-check unless A and B are identical. */
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true
  : false;
type Expect<T extends true> = T;

// The Component's type is inferred from its schema with no widening.
export type TweenDataIsNarrow = [
  Expect<Equal<TweenData["ease"], EaseName>>,
  Expect<Equal<TweenData["start"], "current" | "given">>,
  Expect<Equal<TweenData["target"], "absolute" | "relative">>,
  Expect<Equal<TweenData["elapsed"], number>>,
  Expect<Equal<TweenData["started"], boolean>>,
];

Deno.test("the tweens schema lists every ease and caps the list at 32", () => {
  const list = Tweens.fields.list;
  assertEquals(list.maxLength, 32);
  const ease = list.item.fields.ease;
  assertEquals(ease.values, EASE_NAMES);
  assertEquals(ease.default, "linear");
  assertEquals(Tweens.fields.nextId.default, 1);
});

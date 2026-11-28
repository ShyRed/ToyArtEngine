import { assertEquals } from "@std/assert";
import { defineComponent } from "./component.ts";
import { field } from "./schema.ts";

Deno.test("defineComponent: visual defaults to false and keeps an explicit true (M03 §2.1)", () => {
  const plain = defineComponent("componentTestPlain", {
    doc: "Plain.",
    fields: { n: field.number() },
  });
  const visual = defineComponent("componentTestVisual", {
    doc: "Visual.",
    visual: true,
    fields: {},
  });
  assertEquals(plain.visual, false);
  assertEquals(visual.visual, true);
});

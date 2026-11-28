import { assertEquals } from "@std/assert";
import { STYLE_LAYOUT, styleChannel } from "@toyart/style";
import {
  RENDER_FACING_SECTIONS,
  STYLE_BINDINGS,
  STYLE_CHANNELS_UNUSED_IN_M03,
} from "./style_bindings.ts";

Deno.test("every render-facing channel is bound or listed as unused, exactly once (§6.6)", () => {
  const listed = [
    ...STYLE_BINDINGS.map((binding) => binding.channel),
    ...STYLE_CHANNELS_UNUSED_IN_M03,
  ];
  const duplicates = listed.filter((channel, i) => listed.indexOf(channel) !== i);
  assertEquals(duplicates, []);
  const expected = STYLE_LAYOUT.channels
    .map((channel) => channel.path)
    .filter((path) => RENDER_FACING_SECTIONS.includes(path.split(".")[0]));
  assertEquals([...listed].sort(), [...expected].sort());
});

Deno.test("every bound channel exists in STYLE_LAYOUT and has a target", () => {
  for (const binding of STYLE_BINDINGS) {
    styleChannel(binding.channel); // throws TAE4010 for unknown paths
    assertEquals(binding.target.includes(":"), true, binding.channel);
  }
});

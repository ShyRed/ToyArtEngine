import { assertEquals } from "@std/assert";
import { createSimulation } from "@toyart/core";
import { createStylePlugin, dioramaPreset, storybookPreset } from "@toyart/style";
import { createFeelProfile, readFeelProfile } from "./feel_profile.ts";

for (const [id, preset] of [["diorama", dioramaPreset], ["storybook", storybookPreset]] as const) {
  Deno.test(`the profile read from the Style Vector equals the ${id} feel values`, () => {
    const sim = createSimulation({ plugins: [createStylePlugin({ style: id })] });
    // Start from the other preset, so every value must come from the vector.
    const other = preset === dioramaPreset ? storybookPreset : dioramaPreset;
    const profile = createFeelProfile(other.animation);
    readFeelProfile(profile, sim.world.resource("style").vector);
    assertEquals(profile, createFeelProfile(preset.animation));
    assertEquals(profile.lean.spring, preset.animation.springs[preset.animation.lean.spring]);
    sim.dispose();
  });
}

Deno.test("the default profile is Diorama's (Games without the style Plugin)", () => {
  assertEquals(createFeelProfile().exaggeration, 0.6);
  assertEquals(createFeelProfile().squashClamp, [0.8, 1.2]);
});

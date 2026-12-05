import { assert, assertEquals, assertStringIncludes, assertThrows } from "@std/assert";
import { isToyArtError, type ToyArtError } from "@toyart/core";
import { dioramaPreset } from "./presets/diorama.ts";
import type { StylePreset } from "./style_preset.ts";
import { REQUIRED_PALETTE_SLOTS, validateStylePreset } from "./validate_style_preset.ts";

/** A mutable deep copy of the Diorama preset with `edit` applied. */
function diorama(edit: (preset: StylePreset) => void = () => {}): StylePreset {
  const copy = structuredClone(dioramaPreset) as StylePreset;
  edit(copy);
  return copy;
}

/** Validates `value`, expects TAE4001 and returns the error. */
function invalid(value: unknown): ToyArtError {
  const error = assertThrows(() => validateStylePreset(value));
  assert(isToyArtError(error, "TAE4001"), String(error));
  return error;
}

function paths(error: ToyArtError): string[] {
  return error.problems.map((problem) => problem.path);
}

Deno.test("a valid preset is returned unchanged (same object)", () => {
  const preset = diorama();
  assertEquals(validateStylePreset(preset) === preset, true);
});

Deno.test("a non-object throws TAE4001 with one root problem", () => {
  for (const value of [null, undefined, 42, "diorama", []]) {
    const error = invalid(value);
    assertEquals(paths(error), ["(root)"]);
    assertStringIncludes(error.message, 'Style Preset "(no id)" is invalid.');
  }
});

Deno.test("every problem is reported at once, with the preset id in the message", () => {
  const error = invalid(diorama((preset) => {
    preset.id = "broken";
    preset.camera.fovDeg = 500; // above max
    preset.rim.color = "#FFF" as StylePreset["rim"]["color"]; // not #RRGGBB
    preset.lighting.shadows.strength = Number.NaN; // not finite
    (preset as { version: number }).version = 1; // wrong literal (v1 presets migrate only inside documents)
  }));
  assertStringIncludes(
    error.message,
    'TAE4001 Invalid Style Preset: Style Preset "broken" is invalid.',
  );
  for (const path of ["camera.fovDeg", "rim.color", "lighting.shadows.strength", "version"]) {
    assert(paths(error).some((p) => p.endsWith(path)), `missing ${path} in ${paths(error)}`);
  }
  assertStringIncludes(error.message, "Problems:");
});

Deno.test("an unknown field is a problem with a did-you-mean hint", () => {
  const error = invalid(diorama((preset) => {
    (preset.camera as unknown as Record<string, unknown>).fovDg = 30;
  }));
  const problem = error.problems.find((p) => p.message.includes('"fovDg"'));
  assert(problem, `no problem names "fovDg": ${JSON.stringify(error.problems)}`);
  assertStringIncludes(problem.message, "fovDeg");
});

Deno.test("a missing section and a missing material family are problems", () => {
  const error = invalid(diorama((preset) => {
    delete (preset as Partial<StylePreset>).audio;
    delete (preset.materials as Partial<StylePreset["materials"]>).clay;
  }));
  assert(paths(error).some((p) => p.includes("audio")), String(paths(error)));
  assert(paths(error).some((p) => p.includes("clay")), String(paths(error)));
});

Deno.test("toon mode without bands is a problem", () => {
  const error = invalid(diorama((preset) => {
    preset.shading.mode = "toon";
  }));
  assertEquals(paths(error), ["shading.bands"]);
  assertStringIncludes(error.problems[0].message, "Toon shading needs bands");
});

Deno.test("toon mode with valid bands passes", () => {
  validateStylePreset(diorama((preset) => {
    preset.shading.mode = "toon";
    preset.shading.bands = { thresholds: [0.3, 0.7], values: [0.55, 0.8, 1], softness: 0.04 };
  }));
});

Deno.test("band lists must have matching lengths, 2..5 bands and ascending thresholds", () => {
  const mismatch = invalid(diorama((preset) => {
    preset.shading.bands = { thresholds: [0.5, 0.6], values: [0.6, 1], softness: 0.02 };
  }));
  assertEquals(paths(mismatch), ["shading.bands.thresholds"]);

  const single = invalid(diorama((preset) => {
    preset.shading.bands = { thresholds: [], values: [1], softness: 0.02 };
  }));
  assertEquals(paths(single), ["shading.bands.values"]);

  const descending = invalid(diorama((preset) => {
    preset.shading.bands = { thresholds: [0.7, 0.3], values: [0.5, 0.8, 1], softness: 0.02 };
  }));
  assertEquals(paths(descending), ["shading.bands.thresholds[1]"]);
});

Deno.test("the near plane must be closer than the far plane", () => {
  const error = invalid(diorama((preset) => {
    preset.camera.near = 200;
  }));
  assertEquals(paths(error), ["camera.near"]);
});

Deno.test("palette slot ids are kebab-case", () => {
  const error = invalid(diorama((preset) => {
    preset.palette.slots["FeltGrass"] = "#76C255";
  }));
  assertEquals(paths(error), ["palette.slots.FeltGrass"]);
});

Deno.test("every palette needs the reserved gameplay slots", () => {
  const error = invalid(diorama((preset) => {
    for (const id of REQUIRED_PALETTE_SLOTS) delete preset.palette.slots[id];
    preset.vfx.palette = ["coral"]; // keep the VFX palette valid without "cream"
    preset.sky.clouds.color = "warm-paper"; // keep every Style Color resolvable without "cream"
  }));
  assertEquals(paths(error), REQUIRED_PALETTE_SLOTS.map((id) => `palette.slots.${id}`));
});

Deno.test("VFX palette entries must name existing slots", () => {
  const error = invalid(diorama((preset) => {
    preset.vfx.palette = ["coral", "#FFFFFF", "corall"];
  }));
  assertEquals(paths(error), ["vfx.palette[2]"]);
});

Deno.test("a tiltShift field on the off case is a problem", () => {
  const error = invalid(diorama((preset) => {
    preset.post.dof = { mode: "off", band: 0.1 } as unknown as StylePreset["post"]["dof"];
  }));
  assert(paths(error).some((p) => p.includes("post.dof")), String(paths(error)));
});

Deno.test("problems are JSON-serializable details", () => {
  const error = invalid(diorama((preset) => {
    preset.camera.pitchDeg = -5;
  }));
  assertEquals(JSON.parse(JSON.stringify(error.problems)), error.problems);
  assertEquals(error.details, { id: "diorama" });
});

Deno.test("M03 §3.1: an unresolvable StyleColor is a problem; keys, slots and hexes resolve", () => {
  const error = invalid(diorama((preset) => {
    preset.rim.color = "no-such-slot";
    preset.fog.color = "horizon";
    preset.sky.zenith = "#123456";
  }));
  assertEquals(paths(error), ["rim.color"]);
});

Deno.test("M03 §3.2: recipe, metalness, ratios, ranges and durations are checked", () => {
  const error = invalid(diorama((preset) => {
    preset.materials.felt.microDetail = { recipe: "grain", scale: 0.01, strength: 1 };
    preset.materials.clay.microDetail = { recipe: "none", scale: 0.01, strength: 1 };
    preset.materials.paintedMetal.metalness = 0.5;
    preset.animation.locomotion.fullSpeed = 0;
    preset.rim.mask = [0.4, 0.2];
    preset.fog.near = 50;
    preset.fog.far = 10;
    preset.animation.squashClamp = [1.1, 1.3];
    preset.animation.squash.land.settleS = -0.1;
  }));
  assertEquals(
    paths(error).sort(),
    [
      "materials.felt.microDetail.recipe",
      "materials.paintedMetal.metalness",
      "animation.locomotion.fullSpeed",
      "fog.near",
      "animation.squashClamp",
    ].concat(["rim.mask", "animation.squash.land.settleS"]).sort(),
  );
});

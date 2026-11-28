import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { resolveStyle } from "../resolve_style.ts";
import { createStyleRegistry } from "../style_registry.ts";
import { hexToOklab } from "../vector/oklab.ts";
import { dioramaPreset } from "./diorama.ts";
import { SHIPPED_PALETTES } from "./palettes.ts";
import { SHARED_PALETTE_SLOTS } from "./shared_slots.ts";
import { storybookPreset } from "./storybook.ts";

const STORYBOOK_MD = new URL("../../../../docs/art-style/storybook.md", import.meta.url);

/** The storybook.md palette table: slot id -> [meadow, candy, twilight] (first hex per cell). */
function storybookTable(): Map<string, [string[], string[], string[]]> {
  const text = Deno.readTextFileSync(STORYBOOK_MD);
  const section = text.slice(text.indexOf("## Palettes"), text.indexOf("### Readability check"));
  const rows = new Map<string, [string[], string[], string[]]>();
  for (const line of section.split("\n")) {
    const cells = line.split("|").map((cell) => cell.trim());
    const id = cells[1]?.match(/^`([a-z0-9-.]+)`$/)?.[1];
    if (id === undefined || cells.length < 6) continue;
    const hexes = (cell: string) => [...cell.matchAll(/#[0-9A-Fa-f]{6}/g)].map((m) => m[0]);
    rows.set(id, [hexes(cells[2]), hexes(cells[3]), hexes(cells[4])]);
  }
  return rows;
}

Deno.test("candy and twilight carry storybook.md's columns for every slot the table lists", () => {
  const table = storybookTable();
  assert(table.size >= 20, `parsed ${table.size} rows`);
  for (const [id, [meadow, candy, twilight]] of table) {
    const slots = id === "flower-1..3" ? ["flower-1", "flower-2", "flower-3"] : [id];
    slots.forEach((slot, i) => {
      assertEquals(SHIPPED_PALETTES["storybook/candy"].slots[slot], candy[i], `candy ${slot}`);
      assertEquals(
        SHIPPED_PALETTES["storybook/twilight"].slots[slot],
        twilight[i],
        `twilight ${slot}`,
      );
      assertEquals(SHIPPED_PALETTES["storybook/meadow"].slots[slot], meadow[i], `meadow ${slot}`);
    });
  }
  for (const id of ["storybook/candy", "storybook/twilight"] as const) {
    const palette = SHIPPED_PALETTES[id];
    assertEquals(palette.slots.sky, palette.slots["sky-top"]);
    assertEquals(palette.sky, palette.slots["sky-top"]);
    assertEquals(palette.horizon, palette.slots.horizon);
    assertEquals(palette.shadowTint, palette.slots["shadow-tint"]);
    assertEquals(palette.ink, palette.slots.ink);
    assertEquals(palette.slots["cloud-shade"], palette.slots.cloud);
    assertEquals(palette.slots["ao-tint"], storybookPreset.palette.slots["ao-tint"]);
    assertEquals([palette.aoTint, palette.bounce], [
      storybookPreset.palette.aoTint,
      storybookPreset.palette.bounce,
    ]);
  }
});

Deno.test("meadow and diorama are the presets' own palettes", () => {
  assertEquals(SHIPPED_PALETTES["storybook/meadow"], storybookPreset.palette);
  assertEquals(SHIPPED_PALETTES.diorama, dioramaPreset.palette);
});

Deno.test("per-palette felt-grass, coral and tomato (§3.6 table)", () => {
  const expected = {
    "storybook/meadow": ["#8BD06D", "#FD9F81", "#932415"],
    "storybook/candy": ["#7CE2BD", "#F99C7C", "#E9622E"],
    "storybook/twilight": ["#1C7B5A", "#EA9D60", "#B2392B"],
  } as const;
  for (const [id, [grass, coral, tomato]] of Object.entries(expected)) {
    const slots = SHIPPED_PALETTES[id as keyof typeof expected].slots;
    assertEquals([slots["felt-grass"], slots.coral, slots.tomato], [grass, coral, tomato], id);
  }
});

Deno.test("decor reds sit >= 30° of hue or >= 0.15 L away from that palette's hero", () => {
  const lch = (hex: string) => {
    const [l, a, b] = hexToOklab(hex);
    return { l, h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 };
  };
  for (const [id, palette] of Object.entries(SHIPPED_PALETTES)) {
    if (!id.startsWith("storybook/")) continue;
    const hero = lch(palette.slots["hero-primary"]);
    for (const slot of ["coral", "tomato"]) {
      const red = lch(palette.slots[slot]);
      const hue = Math.abs(((red.h - hero.h + 540) % 360) - 180);
      assert(
        hue >= 30 || Math.abs(red.l - hero.l) >= 0.15,
        `${id} ${slot}: ${hue}°, ΔL ${red.l - hero.l}`,
      );
    }
  }
});

Deno.test("storybook palettes share one slot set; every shared slot is in every shipped palette", () => {
  const storybook = Object.entries(SHIPPED_PALETTES).filter(([id]) => id.startsWith("storybook/"));
  const names = Object.keys(storybook[0][1].slots).sort();
  for (const [id, palette] of storybook) assertEquals(Object.keys(palette.slots).sort(), names, id);
  for (const [id, palette] of Object.entries(SHIPPED_PALETTES)) {
    for (const slot of SHARED_PALETTE_SLOTS) {
      assert(Object.hasOwn(palette.slots, slot), `${id} ${slot}`);
    }
  }
});

Deno.test("shipped palettes are registered; unknown ids throw TAE4006", () => {
  const registry = createStyleRegistry();
  assertEquals(registry.palette("storybook/candy"), SHIPPED_PALETTES["storybook/candy"]);
  const error = assertThrows(() => resolveStyle("storybook", [{ palette: "storybook/cand" }]));
  assert(isToyArtError(error, "TAE4006"));
  assert(Object.isFrozen(SHIPPED_PALETTES["storybook/twilight"].slots));
});

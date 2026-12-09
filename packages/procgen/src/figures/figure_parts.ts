/**
 * The swappable parts of a Toy Figure (M21 contract §15.1): hats and hair rigid on `head`, tools
 * rigid on `hand-r`, backpacks rigid on `chest`. Every part is built from the figure's rig layout,
 * so it fits any proportion and both archetypes. Pure.
 *
 * Parts use four Material Families at most together with the body (`vinyl` body, `felt` hair and
 * knitted hats, `fabric` cloth, `wood` handles and baskets).
 *
 * @module
 */

import { roundedBox } from "../mesh/primitives/rounded_box.ts";
import { transformMesh } from "../mesh/mesh_ops.ts";
import type { MeshData } from "../mesh/mesh_data.ts";
import { type FigurePiece } from "./figure_skin.ts";
import {
  bodyShape,
  capsuleShape,
  discShape,
  type ShapePaint,
  sphereShape,
  type Tessellation,
} from "./figure_shapes.ts";
import { RIG, type ToyRigLayout } from "./toy_rig.ts";
import { FIGURE_PARTS, type FigurePartSlot, type ToyFigureSpec } from "./toy_figure_spec.ts";

export { FIGURE_PARTS };

/** Palette Slot of hair (a shared slot every preset defines). */
export const HAIR_SLOT = "dark-wood";

/** What every part builder gets. */
interface PartContext {
  readonly layout: ToyRigLayout;
  readonly tess: Tessellation;
  readonly colors: ToyFigureSpec["colors"];
  /** Seeded sideways lean of soft parts, in head radii (−0.08..0.08). */
  readonly lean: number;
}

type PartBuilder = (c: PartContext) => MeshData[];

const paint = (slot: string, family: string): ShapePaint => ({ slot, family });

/** The finer half of the tessellation, for small part details. */
function small(tess: Tessellation): Tessellation {
  return { segments: Math.max(6, tess.segments - 4), rings: Math.max(4, tess.rings - 4) };
}

/** Top of the head, the head centre and radius. */
function head(c: PartContext) {
  const l = c.layout;
  return { top: l.headCenterY + l.headRadius, y: l.headCenterY, r: l.headRadius };
}

const HATS: Readonly<Record<string, PartBuilder>> = {
  cap: (c) => {
    const h = head(c);
    const cloth = paint(c.colors.accent, "fabric");
    return [
      sphereShape(cloth, c.tess, { x: 0, y: h.y + h.r * 0.42, z: 0 }, h.r * 1.04, {
        x: 1,
        y: 0.62,
        z: 1,
      }),
      transformMesh(discShape(cloth, c.tess, { x: 0, y: 0, z: 0 }, h.r * 0.62, h.r * 0.1), {
        scale: { x: 1.2, y: 1, z: 1 },
        position: { x: 0, y: h.y + h.r * 0.38, z: h.r * 0.78 },
      }),
    ];
  },
  beanie: (c) => {
    const h = head(c);
    const knit = paint(c.colors.accent, "felt");
    return [
      sphereShape(knit, c.tess, { x: 0, y: h.y + h.r * 0.38, z: 0 }, h.r * 1.06, {
        x: 1,
        y: 0.72,
        z: 1,
      }),
      sphereShape(
        paint("cream", "felt"),
        small(c.tess),
        { x: 0, y: h.top + h.r * 0.2, z: 0 },
        h.r *
          0.24,
      ),
    ];
  },
  "straw-hat": (c) => {
    const h = head(c);
    const straw = paint("sunflower", "wood");
    return [
      discShape(straw, c.tess, { x: 0, y: h.y + h.r * 0.55, z: 0 }, h.r * 1.75, h.r * 0.08),
      bodyShape(straw, small(c.tess), {
        bottom: h.y + h.r * 0.5,
        height: h.r * 0.75,
        radius: h.r * 0.82,
        exponent: 4,
        taper: 0.15,
        depth: 1,
      }),
    ];
  },
  crown: (c) => {
    const h = head(c);
    const gold = paint("collectible", "vinyl");
    const ring = bodyShape(gold, c.tess, {
      bottom: h.top - h.r * 0.22,
      height: h.r * 0.42,
      radius: h.r * 0.62,
      exponent: 8,
      taper: 0,
      depth: 1,
    });
    const points = [0, 1, 2, 3, 4].map((i) => {
      const angle = (i / 5) * Math.PI * 2;
      return sphereShape(gold, small(c.tess), {
        x: Math.sin(angle) * h.r * 0.55,
        y: h.top + h.r * 0.24,
        z: Math.cos(angle) * h.r * 0.55,
      }, h.r * 0.1);
    });
    return [ring, ...points];
  },
};

const HAIR: Readonly<Record<string, PartBuilder>> = {
  tuft: (c) => {
    const h = head(c);
    const felt = paint(HAIR_SLOT, "felt");
    return [-1, 0, 1].map((i) =>
      sphereShape(felt, small(c.tess), {
        x: (i * 0.22 + c.lean) * h.r,
        y: h.top - h.r * 0.05 + (i === 0 ? h.r * 0.08 : 0),
        z: h.r * 0.15 - Math.abs(i) * h.r * 0.05,
      }, h.r * 0.2)
    );
  },
  bob: (c) => {
    const h = head(c);
    return [
      sphereShape(
        paint(HAIR_SLOT, "felt"),
        c.tess,
        { x: 0, y: h.y + h.r * 0.12, z: -h.r * 0.1 },
        h
          .r * 1.08,
        { x: 1.02, y: 0.92, z: 1 },
      ),
    ];
  },
  bun: (c) => {
    const h = head(c);
    const felt = paint(HAIR_SLOT, "felt");
    return [
      sphereShape(felt, c.tess, { x: 0, y: h.y + h.r * 0.3, z: -h.r * 0.12 }, h.r * 1.03, {
        x: 1,
        y: 0.72,
        z: 1,
      }),
      sphereShape(felt, small(c.tess), { x: 0, y: h.top, z: -h.r * 0.55 }, h.r * 0.34),
    ];
  },
  pigtails: (c) => {
    const h = head(c);
    const felt = paint(HAIR_SLOT, "felt");
    return [
      sphereShape(felt, c.tess, { x: 0, y: h.y + h.r * 0.3, z: -h.r * 0.12 }, h.r * 1.03, {
        x: 1,
        y: 0.72,
        z: 1,
      }),
      ...[-1, 1].map((side) =>
        sphereShape(
          felt,
          small(c.tess),
          { x: side * h.r * 1.05, y: h.y, z: -h.r * 0.2 },
          h.r *
            0.3,
          { x: 0.8, y: 1.2, z: 0.8 },
        )
      ),
    ];
  },
};

/** The right hand's centre (the tool hand). */
function hand(c: PartContext) {
  const l = c.layout;
  return { x: -l.handX, y: l.handY, z: 0, r: l.handRadius, h: l.height };
}

const TOOLS: Readonly<Record<string, PartBuilder>> = {
  wrench: (c) => {
    const p = hand(c);
    const metal = paint("pebble-blue-gray", "wood");
    const top = p.y + p.h * 0.2;
    return [
      capsuleShape(metal, small(c.tess), { x: p.x, y: p.y - p.r, z: p.z + p.r * 0.6 }, {
        x: p.x,
        y: top,
        z: p.z + p.r * 0.6,
      }, p.h * 0.018),
      ...[-1, 1].map((side) =>
        capsuleShape(metal, small(c.tess), {
          x: p.x + side * p.h * 0.03,
          y: top,
          z: p.z + p.r * 0.6,
        }, {
          x: p.x + side * p.h * 0.035,
          y: top + p.h * 0.05,
          z: p.z + p.r * 0.6,
        }, p.h * 0.016)
      ),
    ];
  },
  spoon: (c) => {
    const p = hand(c);
    const wood = paint("light-wood", "wood");
    const top = p.y + p.h * 0.18;
    return [
      capsuleShape(wood, small(c.tess), { x: p.x, y: p.y - p.r, z: p.z + p.r * 0.6 }, {
        x: p.x,
        y: top,
        z: p.z + p.r * 0.6,
      }, p.h * 0.014),
      sphereShape(
        wood,
        small(c.tess),
        { x: p.x, y: top + p.h * 0.04, z: p.z + p.r * 0.6 },
        p.h *
          0.045,
        { x: 1, y: 1.3, z: 0.45 },
      ),
    ];
  },
  flag: (c) => {
    const p = hand(c);
    const top = p.y + p.h * 0.45;
    return [
      capsuleShape(paint("light-wood", "wood"), small(c.tess), { x: p.x, y: p.y - p.r, z: p.z }, {
        x: p.x,
        y: top,
        z: p.z,
      }, p.h * 0.012),
      roundedBox({
        slot: c.colors.accent,
        family: "fabric",
        size: { x: p.h * 0.02, y: p.h * 0.13, z: p.h * 0.2 },
        radius: p.h * 0.008,
        segments: 2,
      }),
    ].map((mesh, index) =>
      index === 0
        ? mesh
        : transformMesh(mesh, { position: { x: p.x, y: top - p.h * 0.15, z: p.z + p.h * 0.1 } })
    );
  },
  lantern: (c) => {
    const p = hand(c);
    const body = roundedBox({
      slot: "sunflower",
      family: "vinyl",
      size: { x: p.h * 0.09, y: p.h * 0.11, z: p.h * 0.09 },
      radius: p.h * 0.02,
      segments: 2,
    });
    return [
      transformMesh(body, { position: { x: p.x, y: p.y - p.r - p.h * 0.13, z: p.z } }),
      capsuleShape(paint("dark-wood", "wood"), small(c.tess), {
        x: p.x,
        y: p.y - p.r * 0.5,
        z: p.z,
      }, {
        x: p.x,
        y: p.y - p.r - p.h * 0.02,
        z: p.z,
      }, p.h * 0.008),
    ];
  },
};

/** Behind the chest: where backpacks sit. */
function back(c: PartContext) {
  const l = c.layout;
  return { y: l.chestY, z: -l.bodyRadius * 0.85, w: l.bodyRadius, h: l.height };
}

const BACKPACKS: Readonly<Record<string, PartBuilder>> = {
  satchel: (c) => {
    const b = back(c);
    const bag = roundedBox({
      slot: "wood",
      family: "fabric",
      size: { x: b.w * 0.45, y: b.w * 0.6, z: b.w * 0.3 },
      radius: b.w * 0.08,
      segments: 2,
    });
    return [
      transformMesh(bag, { position: { x: c.layout.bodyRadius * 0.95, y: c.layout.hipsY, z: 0 } }),
    ];
  },
  rucksack: (c) => {
    const b = back(c);
    const bag = roundedBox({
      slot: c.colors.accent,
      family: "fabric",
      size: { x: b.w * 1.1, y: b.w * 1.2, z: b.w * 0.55 },
      radius: b.w * 0.18,
      segments: 2,
    });
    return [transformMesh(bag, { position: { x: 0, y: b.y - b.w * 0.6, z: b.z - b.w * 0.15 } })];
  },
  basket: (c) => {
    const b = back(c);
    return [
      bodyShape(paint("light-wood", "wood"), small(c.tess), {
        bottom: b.y - b.w * 0.6,
        height: b.w * 1.0,
        radius: b.w * 0.55,
        exponent: 6,
        taper: -0.1,
        depth: 0.8,
      }),
    ].map((mesh) => transformMesh(mesh, { position: { x: 0, y: 0, z: b.z - b.w * 0.25 } }));
  },
  "wind-up-key": (c) => {
    const b = back(c);
    const key = paint("collectible", "vinyl");
    const shaftEnd = b.z - b.w * 0.55;
    return [
      capsuleShape(key, small(c.tess), { x: 0, y: b.y, z: b.z + b.w * 0.2 }, {
        x: 0,
        y: b.y,
        z: shaftEnd,
      }, b.w * 0.08),
      ...[-1, 1].map((side) =>
        sphereShape(key, small(c.tess), { x: side * b.w * 0.28, y: b.y, z: shaftEnd }, b.w * 0.22, {
          x: 1,
          y: 0.9,
          z: 0.35,
        })
      ),
    ];
  },
};

const BUILDERS: Readonly<Record<FigurePartSlot, Readonly<Record<string, PartBuilder>>>> = {
  hat: HATS,
  hair: HAIR,
  tool: TOOLS,
  backpack: BACKPACKS,
};

const SLOT_BONES: Readonly<Record<FigurePartSlot, number>> = {
  hat: RIG.head,
  hair: RIG.head,
  tool: RIG.handR,
  backpack: RIG.chest,
};

/**
 * Every part the spec names, as pieces rigid on their bone (hair before hat); `lean` is the seeded
 * sideways lean of soft parts.
 */
export function buildFigureParts(
  spec: ToyFigureSpec,
  layout: ToyRigLayout,
  tess: Tessellation,
  lean = 0,
): FigurePiece[] {
  const context: PartContext = { layout, tess, colors: spec.colors, lean };
  const pieces: FigurePiece[] = [];
  for (const slot of ["hair", "hat", "tool", "backpack"] as const) {
    const id = spec.parts[slot];
    if (id === null) continue;
    const bone = SLOT_BONES[slot];
    for (const mesh of BUILDERS[slot][id](context)) {
      pieces.push({ mesh, skin: { kind: "rigid", bone } });
    }
  }
  return pieces;
}

/** True when every part of {@link FIGURE_PARTS} has a builder (checked by the tests). */
export function everyPartHasBuilder(): boolean {
  return (Object.keys(FIGURE_PARTS) as FigurePartSlot[]).every((slot) =>
    FIGURE_PARTS[slot].every((id) => typeof BUILDERS[slot][id] === "function")
  );
}

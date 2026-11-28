/**
 * The parallax Paper Cutout backdrop of the side-scroller Levels (M03 contract §13.1, §13.2, REN-14,
 * REN-21): five depth layers, each a `paperCutout` + `parallaxLayer` + `cutoutMotion`, repeated
 * along x so a following camera always sees them:
 *
 * | Layer | Depth (z) | Cutouts                         | Spacing |
 * | ----- | --------- | ------------------------------- | ------- |
 * | L0    | +4 m      | foreground bush                 | 15 m    |
 * | L2    | -6 m      | near hills (`hill-near`)        | 9 m     |
 * | L3    | -25 m     | hills (`hill-near`)             | 16 m    |
 * | L4    | -80 m     | far hills, 40 m wide (`hill-far`) | 40 m  |
 * | L5    | -150 m    | clouds (`cloud`)                | 45 m    |
 *
 * Bottoms sit below what the side-scroller camera sees at each depth, so hills never float. Edge
 * thickness is auto (0.03 m up to 3 m tall, else 1 % of the height). The colors are Storybook
 * slots, so the backdrop belongs in Levels with `style: "storybook"`. Seeds derive from the layer
 * and the index, so the backdrop is the same on every load.
 *
 * @module
 */

import type { SpawnData } from "@toyart/engine";

/** One backdrop layer. */
interface BackdropLayer {
  readonly layer: 0 | 2 | 3 | 4 | 5;
  readonly z: number;
  readonly shape: "bush" | "hill" | "cloud";
  readonly width: number;
  readonly height: number;
  /** Bottom of the cutout relative to the ground top. */
  readonly bottom: number;
  readonly spacing: number;
  /** x of the first cutout relative to `fromX`. */
  readonly offset: number;
  readonly color: string;
}

/** The five layers of the backdrop, near to far. */
export const BACKDROP_LAYERS: readonly BackdropLayer[] = [
  {
    layer: 0,
    z: 4,
    shape: "bush",
    width: 2.4,
    height: 1.6,
    bottom: -1.7,
    spacing: 15,
    offset: 0.5,
    color: "felt-grass",
  },
  {
    layer: 2,
    z: -6,
    shape: "hill",
    width: 10,
    height: 6,
    bottom: -4,
    spacing: 9,
    offset: 2,
    color: "hill-near",
  },
  {
    layer: 3,
    z: -25,
    shape: "hill",
    width: 18,
    height: 12,
    bottom: -8,
    spacing: 16,
    offset: 5,
    color: "hill-near",
  },
  {
    layer: 4,
    z: -80,
    shape: "hill",
    width: 40,
    height: 26,
    bottom: -18,
    spacing: 40,
    offset: 10,
    color: "hill-far",
  },
  {
    layer: 5,
    z: -150,
    shape: "cloud",
    width: 14,
    height: 6,
    bottom: 18,
    spacing: 45,
    offset: 8,
    color: "cloud",
  },
];

/** Options of {@link parallaxBackdrop}. */
export interface BackdropOptions {
  /** World x range the backdrop covers (a layer always gets at least one cutout). */
  readonly fromX: number;
  readonly toX: number;
  /** Top of the ground the Level stands on. Default 0. */
  readonly groundY?: number;
}

/** The backdrop cutouts for `fromX..toX`, layer by layer, left to right. */
export function parallaxBackdrop(options: BackdropOptions): SpawnData[] {
  const groundY = options.groundY ?? 0;
  const entities: SpawnData[] = [];
  for (const layer of BACKDROP_LAYERS) {
    for (let i = 0;; i++) {
      const x = options.fromX + layer.offset + i * layer.spacing;
      if (i > 0 && x > options.toX) break;
      entities.push({
        name: { value: `backdrop-L${layer.layer}-${i}` },
        transform: { position: { x, y: groundY + layer.bottom, z: layer.z } },
        paperCutout: {
          shape: layer.shape,
          size: { x: layer.width, y: layer.height },
          seed: layer.layer * 100 + i + 1,
          color: layer.color,
          castShadow: false,
        },
        parallaxLayer: { layer: layer.layer },
        cutoutMotion: {},
      });
    }
  }
  return entities;
}

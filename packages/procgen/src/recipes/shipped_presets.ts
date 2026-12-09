/**
 * The shipped Generator Presets (PROC-16, PROC-36; M11 contract §6.2, §8, M21 contract §14.2):
 * `packages/procgen/presets/*` imported as JSON modules, so workers and tools get them without I/O.
 *
 * @module
 */

import bonesToy from "../../presets/bones.toy.recipe.json" with { type: "json" };
import bridgePlank from "../../presets/bridge.plank.recipe.json" with { type: "json" };
import bushClump from "../../presets/bush.clump.recipe.json" with { type: "json" };
import bushRound from "../../presets/bush.round.recipe.json" with { type: "json" };
import cactusBarrel from "../../presets/cactus.barrel.recipe.json" with { type: "json" };
import cactusColumn from "../../presets/cactus.column.recipe.json" with { type: "json" };
import cliffTier from "../../presets/cliff.tier.recipe.json" with { type: "json" };
import fernClump from "../../presets/fern.clump.recipe.json" with { type: "json" };
import flowerCluster from "../../presets/flower.cluster.recipe.json" with { type: "json" };
import flowerDaisy from "../../presets/flower.daisy.recipe.json" with { type: "json" };
import gourdLobed from "../../presets/gourd.lobed.recipe.json" with { type: "json" };
import grassTuft from "../../presets/grass.tuft.recipe.json" with { type: "json" };
import houseCottage from "../../presets/house.cottage.recipe.json" with { type: "json" };
import houseTower from "../../presets/house.tower.recipe.json" with { type: "json" };
import kitCottage from "../../presets/kit.cottage.recipe.json" with { type: "json" };
import kitGrassFloor from "../../presets/kit.grass-floor.recipe.json" with { type: "json" };
import kitHedge from "../../presets/kit.hedge.recipe.json" with { type: "json" };
import kitPicketFence from "../../presets/kit.picket-fence.recipe.json" with { type: "json" };
import kitRamp from "../../presets/kit.ramp.recipe.json" with { type: "json" };
import kitRoundedStoneLedge from "../../presets/kit.rounded-stone-ledge.recipe.json" with {
  type: "json",
};
import kitScallopedLedge from "../../presets/kit.scalloped-ledge.recipe.json" with { type: "json" };
import kitStairs from "../../presets/kit.stairs.recipe.json" with { type: "json" };
import kitStonePath from "../../presets/kit.stone-path.recipe.json" with { type: "json" };
import kitStoneWall from "../../presets/kit.stone-wall.recipe.json" with { type: "json" };
import kitWoodFloor from "../../presets/kit.wood-floor.recipe.json" with { type: "json" };
import mushroomGiant from "../../presets/mushroom.giant.recipe.json" with { type: "json" };
import mushroomSmallCluster from "../../presets/mushroom.small-cluster.recipe.json" with {
  type: "json",
};
import postRoundFence from "../../presets/post.round-fence.recipe.json" with { type: "json" };
import rockBoulder from "../../presets/rock.boulder.recipe.json" with { type: "json" };
import rockFlatStone from "../../presets/rock.flat-stone.recipe.json" with { type: "json" };
import rockPebbleCluster from "../../presets/rock.pebble-cluster.recipe.json" with { type: "json" };
import rockStack from "../../presets/rock.stack.recipe.json" with { type: "json" };
import rockSteppingStone from "../../presets/rock.stepping-stone.recipe.json" with { type: "json" };
import scatterMeadow from "../../presets/scatter.meadow.recipe.json" with { type: "json" };
import treeConeFir from "../../presets/tree.cone-fir.recipe.json" with { type: "json" };
import treeFanPalm from "../../presets/tree.fan-palm.recipe.json" with { type: "json" };
import treeLayeredBirch from "../../presets/tree.layered-birch.recipe.json" with { type: "json" };
import treeLayeredOak from "../../presets/tree.layered-oak.recipe.json" with { type: "json" };
import treeLollipop from "../../presets/tree.lollipop.recipe.json" with { type: "json" };
import treeRoundOak from "../../presets/tree.round-oak.recipe.json" with { type: "json" };
import type { RecipeDocument } from "./recipe_document.ts";

/** The shipped Generator Presets, sorted by name. */
export const SHIPPED_RECIPES: readonly RecipeDocument[] = ([
  bonesToy,
  bridgePlank,
  bushClump,
  bushRound,
  cactusBarrel,
  cactusColumn,
  cliffTier,
  fernClump,
  flowerCluster,
  flowerDaisy,
  gourdLobed,
  grassTuft,
  houseCottage,
  houseTower,
  kitCottage,
  kitGrassFloor,
  kitHedge,
  kitPicketFence,
  kitRamp,
  kitRoundedStoneLedge,
  kitScallopedLedge,
  kitStairs,
  kitStonePath,
  kitStoneWall,
  kitWoodFloor,
  mushroomGiant,
  mushroomSmallCluster,
  postRoundFence,
  rockBoulder,
  rockFlatStone,
  rockPebbleCluster,
  rockStack,
  rockSteppingStone,
  scatterMeadow,
  treeConeFir,
  treeFanPalm,
  treeLayeredBirch,
  treeLayeredOak,
  treeLollipop,
  treeRoundOak,
] as unknown as RecipeDocument[]).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

/** The Nature Recipes v2 of M21 §14.2 (a subset of {@link SHIPPED_RECIPES}). */
export const NATURE_RECIPE_NAMES: readonly string[] = [
  "tree.layered-oak",
  "tree.layered-birch",
  "tree.fan-palm",
  "bush.clump",
  "fern.clump",
  "flower.cluster",
  "mushroom.giant",
  "mushroom.small-cluster",
  "cactus.column",
  "cactus.barrel",
  "gourd.lobed",
  "rock.stack",
  "cliff.tier",
  "rock.stepping-stone",
  "kit.scalloped-ledge",
  "kit.rounded-stone-ledge",
  "bones.toy",
  "post.round-fence",
];

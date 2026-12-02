/**
 * The shipped Generator Presets (PROC-16; M11 contract §6.2, §8): `packages/procgen/presets/*`
 * imported as JSON modules, so workers and tools get them without I/O.
 *
 * @module
 */

import bridgePlank from "../../presets/bridge.plank.recipe.json" with { type: "json" };
import bushRound from "../../presets/bush.round.recipe.json" with { type: "json" };
import flowerDaisy from "../../presets/flower.daisy.recipe.json" with { type: "json" };
import grassTuft from "../../presets/grass.tuft.recipe.json" with { type: "json" };
import houseCottage from "../../presets/house.cottage.recipe.json" with { type: "json" };
import houseTower from "../../presets/house.tower.recipe.json" with { type: "json" };
import kitCottage from "../../presets/kit.cottage.recipe.json" with { type: "json" };
import kitGrassFloor from "../../presets/kit.grass-floor.recipe.json" with { type: "json" };
import kitHedge from "../../presets/kit.hedge.recipe.json" with { type: "json" };
import kitPicketFence from "../../presets/kit.picket-fence.recipe.json" with { type: "json" };
import kitRamp from "../../presets/kit.ramp.recipe.json" with { type: "json" };
import kitStairs from "../../presets/kit.stairs.recipe.json" with { type: "json" };
import kitStonePath from "../../presets/kit.stone-path.recipe.json" with { type: "json" };
import kitStoneWall from "../../presets/kit.stone-wall.recipe.json" with { type: "json" };
import kitWoodFloor from "../../presets/kit.wood-floor.recipe.json" with { type: "json" };
import rockBoulder from "../../presets/rock.boulder.recipe.json" with { type: "json" };
import rockFlatStone from "../../presets/rock.flat-stone.recipe.json" with { type: "json" };
import rockPebbleCluster from "../../presets/rock.pebble-cluster.recipe.json" with { type: "json" };
import scatterMeadow from "../../presets/scatter.meadow.recipe.json" with { type: "json" };
import treeConeFir from "../../presets/tree.cone-fir.recipe.json" with { type: "json" };
import treeLollipop from "../../presets/tree.lollipop.recipe.json" with { type: "json" };
import treeRoundOak from "../../presets/tree.round-oak.recipe.json" with { type: "json" };
import type { RecipeDocument } from "./recipe_document.ts";

/** The shipped Generator Presets, sorted by name. */
export const SHIPPED_RECIPES: readonly RecipeDocument[] = ([
  bridgePlank,
  bushRound,
  flowerDaisy,
  grassTuft,
  houseCottage,
  houseTower,
  kitCottage,
  kitGrassFloor,
  kitHedge,
  kitPicketFence,
  kitRamp,
  kitStairs,
  kitStonePath,
  kitStoneWall,
  kitWoodFloor,
  rockBoulder,
  rockFlatStone,
  rockPebbleCluster,
  scatterMeadow,
  treeConeFir,
  treeLollipop,
  treeRoundOak,
] as unknown as RecipeDocument[]).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

/**
 * Toy Figures in the engine (M21 contract §15.2, §15.3): what the engine Plugin adds for
 * `toyFigure` Entities.
 *
 * - Hooks: a new `toyFigure` gets `model { asset: "mesh.toy-figure" }`, `animator { graph }` and
 *   `toyFigureFace { blinkSeed: seed }` (values given at spawn are kept); a removed one is
 *   forgotten in `toyFigureModels`. On a Character (`characterController`) the model is offset so
 *   the figure's feet meet the capsule's bottom and turned 180° so it faces the Character's
 *   forward (-z), like a glTF model on a Character ({@link toyFigureModelOf}).
 * - System `engine.toyFigures` (postTick): requests a figure for every Entity whose figure was not
 *   requested at the current detail (`QualitySettings.figureDetail` of the renderer's Quality;
 *   2 without a renderer) with its current `toyFigure` data (`toy_figure_request.ts`), so a
 *   Quality switch and an in-place edit of `seed`, `archetype`, `spec` or `graph` (the inspector,
 *   Game code) regenerate the figure. A `graph` edit also moves `animator.graph` while the
 *   animator still plays the old graph. The generation code (`toy_figure_glue.ts`) loads through
 *   `import()` on the first request.
 * - System `engine.toyFigureMotion` (postTick, before `animation.animator`): feeds the graph
 *   params `speed` (horizontal m/s), `grounded` and `verticalSpeed` from `characterState`, like
 *   the M04 windup graph sources them. Params the Entity's graph does not have are skipped.
 *
 * The built-in graph `anim.toy-figure` is reserved by {@link reserveToyFigureAnimation} in the
 * engine Plugin's setup; the glue registers it with the mesh meta `mesh.toy-figure` on the first
 * request (M21 §2.3: the graph document stays out of the eager bundle), and animators bound to it
 * wait in `loading` until then.
 *
 * Internal module.
 *
 * @module
 */

import { defineSystem, type EntityId, getLogger, type Unsubscribe, type World } from "@toyart/core";
import {
  reserveBuiltInAnimation,
  TOY_FIGURE_GRAPH_ID,
  TOY_FIGURE_MESH_ID,
} from "@toyart/animation";
import { qualitySettings, type Renderer } from "@toyart/render";
import { linkedGame } from "../game_link.ts";
import type * as ToyFigureGlue from "./toy_figure_glue.ts";
import { toyFigureModelsOf } from "./toy_figure_models.ts";
import { toyFigureRequestMatches, toyFigureRequestOf } from "./toy_figure_request.ts";

/** Figure detail of Games without a renderer (headless): the `high` Quality's. */
export const HEADLESS_FIGURE_DETAIL = 2;

const log = getLogger("engine");

let glueLoad: Promise<typeof ToyFigureGlue> | null = null;

function loadGlue(): Promise<typeof ToyFigureGlue> {
  glueLoad ??= import("./toy_figure_glue.ts");
  return glueLoad;
}

/** The figure detail of the Game's current Quality. */
export function currentFigureDetail(world: World): number {
  const game = linkedGame(world) as { readonly renderer?: Renderer } | null;
  const quality = game?.renderer?.quality;
  return quality === undefined ? HEADLESS_FIGURE_DETAIL : qualitySettings(quality).figureDetail;
}

/** Reserves `anim.toy-figure`; the glue registers it on the first request (engine Plugin setup). */
export function reserveToyFigureAnimation(world: World): void {
  reserveBuiltInAnimation(world, [TOY_FIGURE_GRAPH_ID]);
}

/** The `model` a new `toyFigure` Entity gets: feet on the capsule bottom and facing -z on a Character. */
export function toyFigureModelOf(
  entity: { readonly characterController?: { readonly height: number } },
): { asset: string; offset?: { position: Vec3Like; rotationDeg: Vec3Like } } {
  const controller = entity.characterController;
  if (controller === undefined) return { asset: TOY_FIGURE_MESH_ID };
  return {
    asset: TOY_FIGURE_MESH_ID,
    offset: {
      position: { x: 0, y: -controller.height / 2, z: 0 },
      rotationDeg: { x: 0, y: 180, z: 0 },
    },
  };
}

/** A plain vector of the `model.offset` fields. */
interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/** Installs the `toyFigure` hooks (see the module doc); returns their removal. */
export function installToyFigureHooks(world: World): Unsubscribe {
  const figures = world.query({ with: ["toyFigure"] });
  const unsubscribers = [
    figures.onEntityAdded((entity) => {
      const figure = entity.toyFigure;
      world.ensure(entity, "model", toyFigureModelOf(entity));
      world.ensure(entity, "animator", { graph: figure.graph });
      world.ensure(entity, "toyFigureFace", { blinkSeed: figure.seed });
    }),
    figures.onEntityRemoved((entity) => toyFigureModelsOf(world).delete(entity.id)),
  ];
  return () => {
    for (const unsubscribe of unsubscribers) unsubscribe();
  };
}

/** Starts generating the Entity's figure at `detail` (loads the glue first when needed). */
export function requestToyFigure(world: World, entity: EntityId, detail: number): Promise<void> {
  const models = toyFigureModelsOf(world);
  const figure = world.get(entity)?.toyFigure;
  if (figure !== undefined) models.requested.set(entity, toyFigureRequestOf(figure, detail));
  models.started();
  return loadGlue()
    .then((glue) => glue.generateToyFigure(world, entity, detail))
    .catch((error: unknown) => log.warn(`The Toy Figure code did not load: ${String(error)}`))
    .finally(() => models.finished());
}

/** System `engine.toyFigures`. */
export const toyFiguresSystem = defineSystem({
  phase: "postTick",
  doc:
    "Requests a generated Toy Figure for every toyFigure Entity whose figure is missing or was requested at another detail (Quality) or with other toyFigure data.",
  queries: { figures: { with: ["toyFigure"] } },
  run(world, ctx) {
    const entities = ctx.queries.figures.entities;
    if (entities.length === 0) return;
    const detail = currentFigureDetail(world);
    const requested = toyFigureModelsOf(world).requested;
    for (let i = 0; i < entities.length; i++) {
      const entity = entities[i];
      const figure = entity.toyFigure;
      const previous = requested.get(entity.id);
      if (toyFigureRequestMatches(previous, figure, detail)) continue;
      const animator = entity.animator;
      if (previous !== undefined && animator?.graph === previous.graph) {
        animator.graph = figure.graph;
      }
      void requestToyFigure(world, entity.id, detail);
    }
  },
});

/** System `engine.toyFigureMotion`. */
export const toyFigureMotionSystem = defineSystem({
  phase: "postTick",
  doc: "Feeds the Toy Figure graph params speed, grounded and verticalSpeed from characterState.",
  before: ["animation.animator"],
  queries: { moving: { with: ["toyFigure", "animatorPose", "characterState"] } },
  run(_world, ctx) {
    const entities = ctx.queries.moving.entities;
    for (let i = 0; i < entities.length; i++) {
      const entity = entities[i];
      const params = entity.animatorPose.params;
      const state = entity.characterState;
      const velocity = state.velocity;
      if ("speed" in params) {
        params.speed = Math.sqrt(velocity.x * velocity.x + velocity.z * velocity.z);
      }
      if ("grounded" in params) params.grounded = state.grounded ? 1 : 0;
      if ("verticalSpeed" in params) params.verticalSpeed = velocity.y;
    }
  },
});

/**
 * The eager part of `game.figures` (M22 contract §15.2, §2.3): the {@link GameFigures} type, the
 * portrait size and a facade whose first `portrait` call loads the portrait code
 * (`figure_portrait.ts`, its cache and its TAE9053 catalog) through `import()`, so a Game that never
 * asks for a portrait does not download it.
 *
 * @module
 */

import type { Entity, World } from "@toyart/core";

/** TUNED (M22 §15.2): the portrait size in px (square). */
export const PORTRAIT_SIZE_PX = 256;

/** `game.figures` (M21 Toy Figures; M22 §15.2 adds portraits). */
export interface GameFigures {
  /**
   * A head-and-shoulders PNG object URL of the Entity's Toy Figure, {@link PORTRAIT_SIZE_PX} px,
   * rendered once per figure spec and cached in the Generation Cache (kind `portrait`). Rejects
   * with TAE9053 when the Entity has no `toyFigure`; resolves to `""` headless.
   */
  portrait(entity: Entity): Promise<string>;
}

/** The engine's side of `game.figures`: the Game handle releases the portraits when it stops. */
export interface GameFiguresInternal extends GameFigures {
  /** Revokes every portrait URL handed out; a portrait still rendering is revoked when done. */
  dispose(): void;
}

/** Loads the portrait code and builds the real `game.figures` (tests pass their own). */
export type GameFiguresLoader = () => Promise<GameFigures & Partial<GameFiguresInternal>>;

/**
 * The default loader: `figure_portrait.ts` through `import()`, over `renderer`'s capture, which
 * waits for the Toy Figures being generated (Resource `toyFigureModels`) first.
 */
export function defaultGameFiguresLoader(world: World, renderer: unknown): GameFiguresLoader {
  return () =>
    import("./figure_portrait.ts").then((module) =>
      module.createGameFigures(
        world,
        module.portraitCaptureOf(renderer, () => figuresIdle(world)),
      )
    );
}

/** Resolves when no Toy Figure of `world` is being generated (at once without the Resource). */
function figuresIdle(world: World): Promise<void> {
  const has = world.registry.resources().some((resource) => resource.name === "toyFigureModels");
  if (!has) return Promise.resolve();
  const models = world.resource("toyFigureModels") as { whenIdle?(): Promise<void> };
  return models.whenIdle?.() ?? Promise.resolve();
}

/**
 * A `game.figures` that loads its implementation once, on the first `portrait` call; `dispose`
 * releases the loaded one's portraits (also when the load is still in flight).
 */
export function createLazyGameFigures(load: GameFiguresLoader): GameFiguresInternal {
  let loaded: ReturnType<GameFiguresLoader> | null = null;
  return {
    portrait(entity) {
      loaded ??= load();
      // A failed load is retried by the next call.
      loaded.catch(() => (loaded = null));
      return loaded.then((figures) => figures.portrait(entity));
    },
    dispose() {
      const current = loaded;
      loaded = null;
      current?.then((figures) => figures.dispose?.(), () => {});
    },
  };
}

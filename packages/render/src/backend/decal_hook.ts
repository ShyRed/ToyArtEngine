/**
 * The lazy hook of the decal renderer (M16 contract §16, REN-16): the backend owns one
 * {@link DecalHook}, which watches the `transform` + `decal` query and loads
 * `decals/decal_renderer.ts` by `import()` when the first decal Entity appears (or at start when
 * the Level already has one). A Game without decals never fetches the renderer chunk. Until it has
 * loaded, {@link DecalHook.update} does nothing; decals spawned meanwhile are picked up by the
 * renderer's own query when it starts.
 *
 * @module
 */

import { getLogger, type Unsubscribe, type Vec3, type World } from "@toyart/core";
import type { QualityLevel } from "../quality.ts";
import type { DecalToyMaterials } from "../decals/decal_material.ts";
import type { ToySharedUniforms } from "./materials/toy_uniforms.ts";
import type { Scene, ThreeModule } from "./three_types.ts";

/** The lazy renderer module (typed without a static import, so it stays out of this chunk). */
type DecalRendererModule = typeof import("../decals/decal_renderer.ts");
/** The renderer class's instances. */
type DecalRenderer = InstanceType<DecalRendererModule["DecalRenderer"]>;

/** What the hook hands the renderer once it has loaded. */
export interface DecalHookOptions {
  readonly three: ThreeModule;
  readonly world: World;
  readonly scene: Scene;
  readonly materials: DecalToyMaterials;
  /** The shared toy uniforms (the toon lighting model reads them). */
  readonly shared: ToySharedUniforms;
  /** The current toy material class (Quality Preset). */
  readonly materialClass: () => "lite" | "full";
  /** Test seam: the module import (default: `import("../decals/decal_renderer.ts")`). */
  readonly load?: () => Promise<DecalRendererModule>;
}

/** Loads and drives the decal renderer of one backend (see the module doc). */
export class DecalHook {
  readonly #options: DecalHookOptions;
  #unsubscribe: Unsubscribe | null = null;
  #loading: Promise<void> | null = null;
  #renderer: DecalRenderer | null = null;
  #disposed = false;

  constructor(options: DecalHookOptions) {
    this.#options = options;
  }

  /** The renderer, once loaded (null before the first decal). */
  get renderer(): DecalRenderer | null {
    return this.#renderer;
  }

  /** Resolves when the renderer has loaded (at once when no load started). Tests. */
  whenLoaded(): Promise<void> {
    return this.#loading ?? Promise.resolve();
  }

  /** Watches the decal query; loads at once when a decal exists. Outside phases. */
  start(): void {
    const query = this.#options.world.query({ with: ["transform", "decal"] });
    if (query.entities.length > 0) {
      this.#load();
      return;
    }
    this.#unsubscribe = query.onEntityAdded(() => this.#load());
  }

  /** One Frame (preRender, `render.cull`): the renderer's update once it has loaded. */
  update(origin: Readonly<Vec3>, level: QualityLevel): void {
    this.#renderer?.update(origin, level);
  }

  /** Stops watching and disposes the renderer (a load still running is dropped). */
  dispose(): void {
    this.#disposed = true;
    this.#unsubscribe?.();
    this.#unsubscribe = null;
    this.#renderer?.dispose();
    this.#renderer = null;
  }

  #load(): void {
    this.#unsubscribe?.();
    this.#unsubscribe = null;
    if (this.#loading !== null) return;
    const options = this.#options;
    const load = options.load ?? (() => import("../decals/decal_renderer.ts"));
    this.#loading = Promise.all([
      load(),
      import("../decals/decal_material.ts"),
      import("../decals/decal_geometry.ts"),
    ]).then(
      ([{ DecalRenderer }, { defineDecalMaterialFactory }, { buildDecalGeometry }]) => {
        if (this.#disposed) return;
        const renderer = new DecalRenderer({
          three: options.three,
          world: options.world,
          scene: options.scene,
          materials: options.materials,
          createMaterial: defineDecalMaterialFactory(
            options.three as Parameters<typeof defineDecalMaterialFactory>[0],
            options.shared,
          ),
          materialClass: options.materialClass,
          buildGeometry: buildDecalGeometry,
        });
        renderer.start();
        this.#renderer = renderer;
      },
    ).catch((error: unknown) => {
      // A chunk that fails to load leaves decals undrawn; the Game goes on.
      getLogger("render").error(
        `The decal renderer failed to load: ${error instanceof Error ? error.message : error}`,
      );
    });
  }
}

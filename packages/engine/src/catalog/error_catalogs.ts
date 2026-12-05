/**
 * Every engine error catalog with its package (internal): what the engine catalog lists and what
 * `errors_catalog_test.ts` checks against docs/errors.md.
 *
 * The `*ErrorTemplates` objects are not part of any package's public API (their factories are), so
 * this one module reads them by path. Every module it imports is three-free and DOM-free.
 *
 * procgen's catalog (TAE79xx) is not here: it loads with the generation code
 * (`@toyart/procgen/generators`, M11 §2), and this module is in a Game's eager chunks, so the
 * catalog tool passes it in `errorCatalogs` as it does the editor's (M08 §20).
 *
 * @module
 */

import type { ErrorTemplate } from "@toyart/core";
import { animationErrorTemplates } from "../../../animation/src/animation_errors.ts";
import { audioErrorTemplates } from "../../../audio/src/audio_errors.ts";
import { assetsErrorTemplates } from "../../../assets/src/assets_errors.ts";
import { coreErrorTemplates } from "../../../core/src/errors/core_errors.ts";
import { inputErrorTemplates } from "../../../input/src/input_errors.ts";
import { physicsErrorTemplates } from "../../../physics/src/physics_errors.ts";
import { renderErrorTemplates } from "../../../render/src/render_errors.ts";
import { styleErrorTemplates } from "../../../style/src/style_errors.ts";
import { netErrorTemplates } from "../../../net/src/net_errors.ts";
import { realtimeErrorTemplates } from "../../../net/src/realtime/realtime_errors.ts";
import { uiErrorTemplates } from "../../../ui/src/ui_errors.ts";
import { worldErrorTemplates } from "../../../world/src/world_errors.ts";
import { editorGateErrorTemplates } from "../editor/editor_gate_errors.ts";
import { engineErrorTemplates } from "../engine_errors.ts";

/** One package's catalog. */
export interface ErrorCatalog {
  /** Short package name ("core", "assets", ...). */
  readonly pkg: string;
  readonly templates: Readonly<Record<string, ErrorTemplate<never>>>;
}

/** Every catalog, in package order. */
export const ERROR_CATALOGS: readonly ErrorCatalog[] = [
  { pkg: "core", templates: coreErrorTemplates },
  { pkg: "render", templates: renderErrorTemplates },
  { pkg: "input", templates: inputErrorTemplates },
  { pkg: "style", templates: styleErrorTemplates },
  { pkg: "animation", templates: animationErrorTemplates },
  { pkg: "physics", templates: physicsErrorTemplates },
  { pkg: "assets", templates: assetsErrorTemplates },
  { pkg: "world", templates: worldErrorTemplates },
  { pkg: "net", templates: netErrorTemplates },
  // M09 §13: the realtime client and replication (TAE81xx), a second catalog of the net package.
  { pkg: "net", templates: realtimeErrorTemplates },
  { pkg: "engine", templates: engineErrorTemplates },
  { pkg: "ui", templates: uiErrorTemplates },
  // TAE9601 and TAE9611: the editor codes the engine raises before the editor loads (M08 §20).
  { pkg: "editor", templates: editorGateErrorTemplates },
  // M14 §18, ADR 0095: TAE98xx (the audio catalog is part of the eager `@toyart/audio` entry).
  { pkg: "audio", templates: audioErrorTemplates },
];

/**
 * Level Scripts (M04 §6.4): named code that runs after a Level document's Entities spawn (the
 * document's `script`), registered by createGame({ levelScripts }), the Project Definition or a
 * Plugin's setup.
 *
 * @module
 */

import { defineResource, didYouMean, type ResourceDefinition, type World } from "@toyart/core";
import { worldErrors } from "../world_errors.ts";
import type { LevelContext } from "./level_definition.ts";

/** Level Script names: camelCase. */
const LEVEL_SCRIPT_NAME = /^[a-z][a-zA-Z0-9]*$/;

/** Code that runs after a Level's Entities spawn; same signature as LevelDefinition.setup. */
export type LevelScript = (world: World, ctx: LevelContext) => void;

/** Resource "levelScripts". */
export interface LevelScripts {
  /** TAE7303 for a duplicate name. Name: camelCase. */
  register(name: string, script: LevelScript): void;
  has(name: string): boolean;
  /** TAE7303 with did-you-mean for an unknown name. */
  get(name: string): LevelScript;
  /** Registered names, sorted. */
  names(): readonly string[];
}

declare module "@toyart/core" {
  interface ResourceTypes {
    levelScripts: LevelScripts;
  }
}

/** Internal: an empty Level Script registry. */
export function createLevelScripts(): LevelScripts {
  const scripts = new Map<string, LevelScript>();
  return {
    register(name: string, script: LevelScript): void {
      if (!LEVEL_SCRIPT_NAME.test(name) || scripts.has(name) || typeof script !== "function") {
        throw worldErrors.unknownLevelScript({
          name: String(name),
          candidates: [],
          duplicate: scripts.has(name),
        });
      }
      scripts.set(name, script);
    },
    has: (name) => scripts.has(name),
    get(name: string): LevelScript {
      const script = scripts.get(name);
      if (script === undefined) {
        throw worldErrors.unknownLevelScript({
          name,
          candidates: didYouMean(name, [...scripts.keys()]),
        });
      }
      return script;
    },
    names: () => [...scripts.keys()].sort(),
  };
}

/**
 * Resource "levelScripts" for one Game, with `initial` registered at creation (the Project
 * Definition's scripts, then createGame({ levelScripts }); a duplicate name throws TAE7303).
 */
export function createLevelScriptsResource(
  initial: readonly Readonly<Record<string, LevelScript>>[] = [],
): ResourceDefinition<"levelScripts", LevelScripts> {
  return defineResource("levelScripts", {
    doc:
      "Level Scripts by name: the code a Level document's `script` runs after its Entities spawn.",
    create: (): LevelScripts => {
      const scripts = createLevelScripts();
      for (const group of initial) {
        for (const [name, script] of Object.entries(group)) scripts.register(name, script);
      }
      return scripts;
    },
  });
}

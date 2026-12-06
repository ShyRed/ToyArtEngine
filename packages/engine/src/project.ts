/**
 * Project Definitions (M04 §11.1): the one object per app (`<app>/toyart.project.ts`) that declares
 * the app's Project (content folder) together with the code that gives it meaning (Plugins, Level
 * Scripts, input). The Game, the importer, the schema and catalog tools and the headless tests all
 * read it, so they never disagree about Components, Level Scripts or Actions.
 *
 * @module
 */

import { type AssetOptions, isAssetId } from "@toyart/assets";
import type { Plugin } from "@toyart/core";
import type { MusicScore, MusicStyle, SfxPreset, ToyInstrument } from "@toyart/procgen";
import type { InputOptions } from "@toyart/input";
import type { LevelScript } from "@toyart/world";
import type { UiOptions } from "@toyart/ui";
import { engineErrors } from "./engine_errors.ts";
import type { MultiplayerOptions } from "./net/realtime_options.ts";
import {
  type LocalPlayersOptions,
  resolveLocalPlayersOptions,
} from "./local_coop/local_players_options.ts";

/** An app's Project Definition: content location, Plugins, Level Scripts, input and start Level. */
export interface ProjectDefinition {
  /** Lower-case kebab ("sandbox", "demo"). */
  readonly name: string;
  /**
   * `import.meta.url` of the toyart.project.ts module. Content paths resolve against it at runtime
   * (a variable, so Vite never rewrites it as an asset URL).
   */
  readonly projectUrl: string;
  /** Content folder relative to the project module, "/" separators, no trailing slash. Default "content". */
  readonly contentDir?: string;
  /** Browser URL of the content folder relative to Vite's BASE_URL. Default "content/" (toyartContentPlugin's base). */
  readonly contentUrl?: string;
  /** Game Plugins (Components, Systems, document formats). Engine Plugins are always added. */
  readonly plugins?: readonly Plugin[];
  /** Level Scripts by name (Level documents' "script"). */
  readonly levelScripts?: Readonly<Record<string, LevelScript>>;
  /**
   * The project's Actions, Axes and Bindings (Actions can only be declared through input options).
   * createGame merges options.input over it per Action/Axis name, options winning; scalar fields
   * (deadzone, touchControls, ...) from options win when set.
   */
  readonly input?: InputOptions;
  /** Asset ID of the first Level (createGame uses it unless options.level or options.startLevel is set). */
  readonly startLevel?: string;
  /** Registry options other than the manifest location (budgets, verifyHashes). */
  readonly assets?: Omit<AssetOptions, "manifest" | "source">;
  /** UI options (String Tables, default locale, Glyph Set; M05 §16.1); createGame({ ui }) wins per field. */
  readonly ui?: UiOptions;
  /** Editor settings of this Project (EDT-19). */
  readonly editor?: ProjectEditorOptions;
  /** Realtime multiplayer defaults (M09 §11.1); createGame({ multiplayer }) wins key by key. */
  readonly multiplayer?: MultiplayerOptions;
  /**
   * Local co-op defaults (M20 §12.1): most Local Players, joining, keyboard halves, the Device Loss
   * policy, the Player Character Prefab, arrows and badges. createGame({ localPlayers }) wins
   * field by field; invalid values throw TAE9030 in createGame (and in defineProject).
   */
  readonly localPlayers?: LocalPlayersOptions;
  /**
   * The Project's SFX Presets (M14 §16.1), played as `sfx.<name>`; `createGame({ audio:
   * { sfxPresets } })` adds more after these. Validated when the audio runtime loads (TAE7950; a
   * shipped name is TAE9807).
   */
  readonly sfxPresets?: readonly SfxPreset[];
  /**
   * The Project's Music Styles (M15 §11.1), played with `game.audio.music.playStyle(name)`;
   * `createGame({ audio: { musicStyles } })` adds more after these (a later one of the same name
   * wins, and a shipped name is replaced for this Game). Validated when the music runtime loads
   * (TAE7960).
   */
  readonly musicStyles?: readonly MusicStyle[];
  /** The Project's Toy Instruments (M15 §11.1; TAE7961), before `createGame`'s. */
  readonly musicInstruments?: readonly ToyInstrument[];
  /** The Project's Music Scores (M15 §11.1; TAE7962), before `createGame`'s. */
  readonly musicScores?: readonly MusicScore[];
}

/** Editor settings of a Project (M08 §3.1). */
export interface ProjectEditorOptions {
  /** Lazy loaders of Editor Extensions; called once, when the editor first opens. */
  readonly extensions?: readonly (() => Promise<{ readonly default: EditorExtensionLike }>)[];
}

/** Structural type of `defineEditorExtension(...)`'s result (the engine never imports the editor). */
export interface EditorExtensionLike {
  readonly kind: "editorExtension";
  readonly name: string;
}

/** Lower-case kebab project names. */
const PROJECT_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** camelCase Level Script names. */
const SCRIPT_NAME = /^[a-z][a-zA-Z0-9]*$/;
/** "/"-separated relative folder without a trailing slash, no "..". */
const CONTENT_DIR = /^(?!\/)(?!.*\.\.)[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;

/** The first problem of a definition, or undefined when it is valid. */
function projectProblem(definition: ProjectDefinition): string | undefined {
  if (typeof definition.name !== "string" || !PROJECT_NAME.test(definition.name)) {
    return 'name must be lower-case kebab ("sandbox", "my-game")';
  }
  if (typeof definition.projectUrl !== "string" || !URL.canParse(definition.projectUrl)) {
    return "projectUrl must be the module's import.meta.url";
  }
  if (definition.contentDir !== undefined && !CONTENT_DIR.test(definition.contentDir)) {
    return 'contentDir must be a relative "/"-separated folder without a trailing slash or ".."';
  }
  if (
    definition.startLevel !== undefined &&
    (!isAssetId(definition.startLevel) || !definition.startLevel.startsWith("level."))
  ) {
    return `startLevel "${definition.startLevel}" must be a level.* Asset ID`;
  }
  for (const name of Object.keys(definition.levelScripts ?? {})) {
    if (!SCRIPT_NAME.test(name)) return `Level Script name "${name}" must be camelCase`;
    if (typeof definition.levelScripts?.[name] !== "function") {
      return `Level Script "${name}" must be a function`;
    }
  }
  const extensions = definition.editor?.extensions;
  if (extensions !== undefined) {
    if (!Array.isArray(extensions) || extensions.some((loader) => typeof loader !== "function")) {
      return "editor.extensions must be a list of loaders, each a function returning a dynamic import of an Editor Extension module";
    }
  }
  return undefined;
}

/** Validates (TAE9012: name pattern, startLevel prefix, levelScripts names, editor loaders; TAE9030: localPlayers) and returns the definition frozen. */
export function defineProject(definition: ProjectDefinition): ProjectDefinition {
  const reason = projectProblem(definition);
  if (reason !== undefined) {
    throw engineErrors.invalidProject({ project: String(definition?.name), reason });
  }
  resolveLocalPlayersOptions(definition.localPlayers, undefined); // TAE9030
  return Object.freeze({ ...definition });
}

/** file: (Deno) or http(s): URL of the content folder: new URL(contentDir + "/", projectUrl). Pure URL math, no Deno API. */
export function projectContentUrl(project: ProjectDefinition): URL {
  return new URL(`${project.contentDir ?? "content"}/`, project.projectUrl);
}

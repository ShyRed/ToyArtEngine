/**
 * Console Commands (DEV-13, M05 contract §15.1): the headless-capable registry behind
 * `game.commands` and the dev console. `run(line)` parses one line and never throws: errors become
 * `ok: false` results (TAE9016 unknown command with did-you-mean, TAE9017 wrong arguments with the
 * usage line, TAE9018 the command threw; a ToyArtError a command throws keeps its own code, so
 * `spawn` of an unknown Prefab reports the world's TAE7401).
 *
 * Commands run outside phases (the console UI, automation, tests). The built-in commands live in
 * `builtin_commands.ts` and are registered only behind the literal dev gate (§15.2).
 *
 * @module
 */

import { didYouMean, getLogger, isToyArtError, type World } from "@toyart/core";
import { engineErrors } from "../../engine_errors.ts";
import type { GameBase } from "../../game.ts";
import { type ConsoleArgKind, parseConsoleArgument, tokenizeLine } from "./console_parse.ts";

export type { ConsoleArgKind } from "./console_parse.ts";

/** One argument of a command. */
export interface ConsoleArg {
  /** The key of the parsed value in `run`'s `args` (camelCase). */
  readonly name: string;
  /**
   * How the token is parsed (a token that does not parse fails the line with usage): `string` as
   * typed (quote it to include spaces); `number` a finite decimal; `boolean` `on`, `off`, `true`,
   * `false`, `1` or `0`; `assetId` an Asset ID (`prefab.gear`); `entity` the EntityId of a live
   * Entity or a Stable ID, passed to `run` as the EntityId number.
   */
  readonly kind: ConsoleArgKind;
  /** One line shown in `help` and the usage. */
  readonly doc: string;
  /** Optional arguments come last. */
  readonly optional?: boolean;
}

/** What a running command receives. */
export interface ConsoleContext {
  /** The Game the console belongs to. */
  readonly game: GameBase;
  /** The Game's World. */
  readonly world: World;
  /** Prints a line to the console output (and the log at info). */
  print(line: string): void;
}

/** A command. */
export interface ConsoleCommand {
  /** camelCase with at most one dotted prefix ("spawn", "net.json"). */
  readonly name: string;
  /** One line shown in `help`. */
  readonly doc: string;
  /** Positional arguments, in order (optional ones last). */
  readonly args?: readonly ConsoleArg[];
  /**
   * Runs the command with the parsed arguments (by name); a returned string is printed. A throw or
   * rejection becomes `ok: false` with the error's code and message.
   */
  run(
    args: Readonly<Record<string, string | number | boolean>>,
    context: ConsoleContext,
  ): string | void | Promise<string | void>;
}

/** The outcome of one line. */
export interface ConsoleResult {
  /** False when the line did not parse, the command is unknown, or the command threw. */
  readonly ok: boolean;
  /** What the command printed and returned, line by line. */
  readonly output: string;
  /** Present when ok is false. */
  readonly error?: { readonly code: string; readonly message: string };
}

/** `game.commands` (Resource "consoleCommands"). */
export interface ConsoleCommands {
  /** TAE9019 on a duplicate name. Returns an unregister function. */
  register(command: ConsoleCommand): () => void;
  /** Parses and runs one line ("spawn prefab.gear 0 1 0"); never throws: errors become ok: false. */
  run(line: string): Promise<ConsoleResult>;
  /** Every registered command sorted by name, with its usage line ("spawn <prefab> [x]"). */
  list(): readonly { readonly name: string; readonly doc: string; readonly usage: string }[];
}

/** The registry plus the late-bound Game (the Game handle attaches itself). */
export interface ConsoleCommandsInternal extends ConsoleCommands {
  attachGame(game: GameBase): void;
}

/** "name <required> [optional]": the usage line of a command. */
export function consoleUsage(command: ConsoleCommand): string {
  const args = (command.args ?? []).map((arg) => arg.optional ? `[${arg.name}]` : `<${arg.name}>`);
  return [command.name, ...args].join(" ");
}

/** A failed result from an error; `printed` lines come first in the output. */
function failure(error: unknown, printed: readonly string[] = []): ConsoleResult {
  const code = isToyArtError(error) ? error.code : "TAE9018";
  const message = error instanceof Error ? error.message : String(error);
  return { ok: false, output: [...printed, message].join("\n"), error: { code, message } };
}

/** The parsed arguments of a command, or the TAE9017 error. */
function parseArguments(
  command: ConsoleCommand,
  tokens: readonly string[],
  world: World,
): Record<string, string | number | boolean> | Error {
  const declared = command.args ?? [];
  const required = declared.filter((arg) => arg.optional !== true).length;
  const invalid = () =>
    engineErrors.invalidConsoleArguments({ name: command.name, usage: consoleUsage(command) });
  if (tokens.length < required || tokens.length > declared.length) return invalid();
  const args: Record<string, string | number | boolean> = {};
  for (let i = 0; i < tokens.length; i++) {
    const value = parseConsoleArgument(declared[i].kind, tokens[i], world);
    if (value === undefined) return invalid();
    args[declared[i].name] = value;
  }
  return args;
}

/** Creates the registry of one Game. */
export function createConsoleCommands(world: World): ConsoleCommandsInternal {
  const log = getLogger("engine");
  const commands = new Map<string, ConsoleCommand>();
  let game: GameBase | null = null;

  const unknown = (name: string) =>
    failure(engineErrors.unknownConsoleCommand({
      name,
      candidates: didYouMean(name, [...commands.keys()]),
    }));

  return {
    attachGame(attached) {
      game = attached;
    },
    register(command) {
      if (commands.has(command.name)) {
        throw engineErrors.duplicateConsoleCommand({ name: command.name });
      }
      commands.set(command.name, command);
      return () => {
        if (commands.get(command.name) === command) commands.delete(command.name);
      };
    },
    list() {
      return [...commands.values()]
        .map((command) => ({ name: command.name, doc: command.doc, usage: consoleUsage(command) }))
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    },
    async run(line) {
      const split = tokenizeLine(line);
      if (!split.ok) {
        const name = line.trim().split(/\s+/)[0] ?? "";
        const command = commands.get(name);
        if (command === undefined) return unknown(name);
        return failure(
          engineErrors.invalidConsoleArguments({ name, usage: consoleUsage(command) }),
        );
      }
      const [name, ...tokens] = split.tokens;
      if (name === undefined) return { ok: true, output: "" };
      const command = commands.get(name);
      if (command === undefined) return unknown(name);
      const args = parseArguments(command, tokens, world);
      if (args instanceof Error) return failure(args);
      const printed: string[] = [];
      try {
        if (game === null) throw new Error("no Game is attached to this registry");
        const context: ConsoleContext = {
          game,
          world,
          print(text) {
            printed.push(text);
            log.info(`[console] ${text}`);
          },
        };
        const result = await command.run(args, context);
        if (typeof result === "string") printed.push(result);
        return { ok: true, output: printed.join("\n") };
      } catch (error) {
        if (isToyArtError(error)) return failure(error, printed);
        const message = error instanceof Error ? error.message : String(error);
        return failure(engineErrors.consoleCommandFailed({ name, message }), printed);
      }
    },
  };
}

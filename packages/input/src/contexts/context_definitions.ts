/**
 * Binding Context definitions (INP-06, M05 contract §8.2): what a Game passes in
 * `createGame({ input: { contexts } })`, merged over the built-in contexts and resolved so every
 * Action and Axis belongs to exactly one context (TAE3011 lists every problem).
 *
 * Internal module; the types are re-exported from mod.ts.
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import { inputErrors } from "../input_errors.ts";
import type { ActionName, AxisName } from "../input_names.ts";

/** One Binding Context as a Game defines it. */
export interface BindingContextDefinition {
  readonly doc?: string;
  /** Actions this context owns (each Action belongs to exactly one context; TAE3011). */
  readonly actions?: readonly ActionName[];
  /** Axes this context owns. */
  readonly axes?: readonly AxisName[];
  /** What contexts below get while this one is the top active context. Default "block". */
  readonly below?: "block" | "pass";
  /**
   * For a "pass" context: the context it is normally pushed over (conflict scope, §8.4). Default
   * "gameplay". Ignored for "block" contexts. Unknown name: TAE3011.
   */
  readonly over?: string;
}

/** A context after merging and validation. */
export interface ResolvedBindingContext {
  readonly name: string;
  readonly doc: string;
  /** Owned Actions; for "gameplay" every Action no other context lists. */
  readonly actions: readonly string[];
  readonly axes: readonly string[];
  readonly below: "block" | "pass";
  /** The context a "pass" context sits over (null for "block" contexts). */
  readonly over: string | null;
}

/** camelCase context names. */
const CONTEXT_NAME = /^[a-z][a-zA-Z0-9]*$/;

/**
 * Merges `game` over `defaults` per name (lists appended, `below`/`doc`/`over` replaced), checks
 * every rule and returns the contexts with "gameplay" first. TAE3011 with every problem.
 */
export function resolveBindingContexts(
  defaults: Readonly<Record<string, BindingContextDefinition>>,
  game: Readonly<Record<string, BindingContextDefinition>> | undefined,
  actionNames: readonly string[],
  axisNames: readonly string[],
): ResolvedBindingContext[] {
  const problems: ValidationProblem[] = [];
  const merged = new Map<string, BindingContextDefinition>(Object.entries(defaults));
  for (const [name, definition] of Object.entries(game ?? {})) {
    const path = `input.contexts.${name}`;
    if (!CONTEXT_NAME.test(name)) problems.push({ path, message: "names are camelCase" });
    if (name === "editor") {
      problems.push({ path, message: '"editor" is reserved for the M08 editor' });
      continue;
    }
    if (
      name === "gameplay" && (definition.actions !== undefined || definition.axes !== undefined)
    ) {
      problems.push({
        path,
        message: '"gameplay" may only set doc: it owns every unclaimed target',
      });
    }
    const base = merged.get(name) ?? {};
    merged.set(name, {
      doc: definition.doc ?? base.doc,
      actions: [...(base.actions ?? []), ...(definition.actions ?? [])],
      axes: [...(base.axes ?? []), ...(definition.axes ?? [])],
      below: definition.below ?? base.below,
      over: definition.over ?? base.over,
    });
  }
  const owner = new Map<string, string>();
  const claim = (kind: string, target: string, context: string, known: readonly string[]) => {
    const path = `input.contexts.${context}.${kind}`;
    if (!known.includes(target)) {
      problems.push({
        path,
        message: `unknown ${kind === "actions" ? "Action" : "Axis"} "${target}"`,
      });
      return;
    }
    const previous = owner.get(target);
    if (previous !== undefined && previous !== context) {
      problems.push({ path, message: `"${target}" already belongs to context "${previous}"` });
      return;
    }
    owner.set(target, context);
  };
  for (const [name, definition] of merged) {
    if (name === "gameplay") continue;
    for (const action of definition.actions ?? []) claim("actions", action, name, actionNames);
    for (const axis of definition.axes ?? []) claim("axes", axis, name, axisNames);
    if (definition.over !== undefined && !merged.has(definition.over)) {
      problems.push({
        path: `input.contexts.${name}.over`,
        message: `unknown context "${definition.over}"`,
      });
    }
  }
  if (problems.length > 0) {
    throw inputErrors.invalidBindingContexts({ count: problems.length }, problems);
  }
  const resolved: ResolvedBindingContext[] = [];
  for (const [name, definition] of merged) {
    const isGameplay = name === "gameplay";
    const below = definition.below ?? "block";
    resolved.push({
      name,
      doc: definition.doc ?? "",
      actions: isGameplay
        ? actionNames.filter((action) => !owner.has(action))
        : [...new Set(definition.actions ?? [])],
      axes: isGameplay
        ? axisNames.filter((axis) => !owner.has(axis))
        : [...new Set(definition.axes ?? [])],
      below,
      over: below === "pass" ? definition.over ?? "gameplay" : null,
    });
  }
  resolved.sort((a, b) => (a.name === "gameplay" ? -1 : b.name === "gameplay" ? 1 : 0));
  return resolved;
}

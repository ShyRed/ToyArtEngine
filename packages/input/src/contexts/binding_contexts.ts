/**
 * The Binding Context stack (`input.contexts`, INP-06, M05 contract §8.3). Pushing a context
 * returns its release; releases may happen in any order. Push and release throw TAE3017 inside
 * Tick phases, so the routing a Tick sees is fixed for the whole Tick.
 *
 * Every push and release recompiles the control routing at once (`RoutingHost.setRouting`): Actions
 * whose context stops being active are released, controls that are down are suppressed until they
 * go up (contract §8.3), so nothing leaks across a menu switch.
 *
 * Internal module; the `BindingContexts` type is re-exported from mod.ts.
 *
 * @module
 */

import { didYouMean } from "@toyart/core";
import { inputErrors } from "../input_errors.ts";
import type { ResolvedBindingContext } from "./context_definitions.ts";

/** The Binding Context stack of one Game. */
export interface BindingContexts {
  /** Active stack bottom to top; always starts with "gameplay". Allocation-free to read. */
  readonly stack: readonly string[];
  /** The top of the stack. */
  readonly top: string;
  /** Every defined context name. */
  readonly names: readonly string[];
  /** True when the context currently receives input (it is the top, or every context above it passes). */
  isActive(name: string): boolean;
  /**
   * Pushes `name` (TAE3010 when unknown or "gameplay") and returns its release. Releases may happen
   * in any order; a released entry leaves the stack wherever it is. Calling a release twice is a
   * no-op. `reason` shows in automation and logs. Push and release throw TAE3017 inside
   * preTick/tick/postTick (`world.phase`); call them from frame phases, DOM handlers or outside phases.
   */
  push(name: string, options?: { readonly reason?: string }): () => void;
  /** Increments on every push and release. */
  readonly version: number;
}

/** What the stack needs from the input runtime (M05 §20.2 seams). */
export interface RoutingHost {
  /**
   * Recompiles control routing after a push, a release or a Binding change: claims, liveness,
   * suppression of every held control and the refresh of every live Action (§8.3 rules 1–4).
   */
  setRouting(): void;
  /** TAE3017 inside Tick phases. */
  assertRoutingChangeAllowed(operation: string): void;
  /** Suppresses every control that is down now until its next up transition. */
  suppressHeldControls(): void;
}

/** The stack implementation plus the push reasons (automation, logs). */
export interface BindingContextsRuntime extends BindingContexts {
  /** The `reason` of each stack entry, bottom to top ("" for gameplay and pushes without one). */
  readonly reasons: readonly string[];
  /** The resolved definition of a context (undefined when unknown). */
  definition(name: string): ResolvedBindingContext | undefined;
}

interface StackEntry {
  readonly name: string;
  readonly reason: string;
}

/** The `input.contexts` object of one runtime. */
export function createBindingContexts(
  host: RoutingHost,
  contexts: readonly ResolvedBindingContext[],
): BindingContextsRuntime {
  const definitions = new Map(contexts.map((context) => [context.name, context]));
  const names = contexts.map((context) => context.name);
  const entries: StackEntry[] = [{ name: "gameplay", reason: "" }];
  const stack: string[] = ["gameplay"];
  const reasons: string[] = [""];
  let version = 0;

  const rebuild = () => {
    stack.length = 0;
    reasons.length = 0;
    for (const entry of entries) {
      stack.push(entry.name);
      reasons.push(entry.reason);
    }
    version += 1;
    host.setRouting();
  };

  return {
    stack,
    reasons,
    names,
    get top() {
      return stack[stack.length - 1];
    },
    get version() {
      return version;
    },
    definition: (name) => definitions.get(name),
    isActive(name: string): boolean {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i] === name) return true;
        if (definitions.get(stack[i])?.below !== "pass") return false;
      }
      return false;
    },
    push(name: string, options?: { readonly reason?: string }): () => void {
      host.assertRoutingChangeAllowed(`input.contexts.push("${name}")`);
      if (name === "gameplay" || !definitions.has(name)) {
        const pushable = names.filter((candidate) => candidate !== "gameplay");
        throw inputErrors.unknownBindingContext({ name, candidates: didYouMean(name, pushable) });
      }
      const entry: StackEntry = { name, reason: options?.reason ?? "" };
      entries.push(entry);
      rebuild();
      let released = false;
      return () => {
        if (released) return;
        host.assertRoutingChangeAllowed(`release of input.contexts.push("${name}")`);
        released = true;
        entries.splice(entries.indexOf(entry), 1);
        rebuild();
      };
    },
  };
}

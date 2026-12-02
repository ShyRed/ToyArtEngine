/**
 * The Generator registry (M03 contract §5): the `generators` Resource's type.
 *
 * @module
 */

import { createData, didYouMean, type Fields, validateData } from "@toyart/core";
import type { Generator, GeneratorOutputKind } from "./generator.ts";
import { procgenErrors } from "./procgen_errors.ts";

/** Registered Generators of one World. */
export interface GeneratorRegistry {
  /** Duplicate name with a different object: TAE7903. */
  register(generator: Generator): void;
  has(name: string): boolean;
  /** Unknown: TAE7901 with did-you-mean. */
  get(name: string): Generator;
  /** Validates and default-fills params (core validateData; problems -> TAE7902), then run(). */
  run<O = unknown>(
    name: string,
    seed: number,
    params?: Readonly<Record<string, unknown>>,
    input?: unknown,
  ): O;
  /** name, version, doc and output kind of every registered Generator, sorted by name. */
  list(): readonly GeneratorSummary[];
}

/** One row of {@link GeneratorRegistry.list}. */
export interface GeneratorSummary {
  readonly name: string;
  readonly version: number;
  readonly doc: string;
  /** What run() returns (M11 §6.5); "data" when the Generator does not say. */
  readonly output: GeneratorOutputKind;
}

/** A registry holding `generators`. */
export function createGeneratorRegistry(
  generators: readonly Generator[] = [],
): GeneratorRegistry {
  const byName = new Map<string, Generator>();
  const registry: GeneratorRegistry = {
    register(generator) {
      const existing = byName.get(generator.name);
      if (existing !== undefined && existing !== generator) {
        throw procgenErrors.duplicateGenerator({ name: generator.name });
      }
      byName.set(generator.name, generator);
    },
    has: (name) => byName.has(name),
    get(name) {
      const generator = byName.get(name);
      if (generator !== undefined) return generator;
      throw procgenErrors.unknownGenerator({
        name: String(name),
        candidates: didYouMean(String(name), [...byName.keys()]),
      });
    },
    run<O>(name: string, seed: number, params = {}, input?: unknown): O {
      const generator = registry.get(name);
      const fields = generator.params as Fields;
      const problems = validateData(fields, { ...createData(fields), ...params });
      const filled = createData(fields, params as never);
      if (problems.length > 0) {
        throw procgenErrors.invalidGenerator({
          name,
          reason: problems.map((problem) => `${problem.path}: ${problem.message}`).join("; "),
        }, problems);
      }
      return generator.run(seed, filled as never, input as never) as O;
    },
    list: () =>
      [...byName.values()]
        .map(({ name, version, doc, output }) => ({ name, version, doc, output: output ?? "data" }))
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
  };
  for (const generator of generators) registry.register(generator);
  return registry;
}

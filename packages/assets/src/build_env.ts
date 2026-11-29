/**
 * Whether this is a dev build (M04 §10.5): dev builds verify fetched bytes against the manifest
 * (TAE7007) and run the migration leaf diff (D3). Read from Vite's `import.meta.env`, which Vite
 * replaces at build time; outside Vite (Deno tests, tools, headless Games) it is undefined, which
 * counts as a dev build (the engine's `build_flags.ts` rule).
 *
 * Internal module.
 *
 * @module
 */

/** The part of Vite's `import.meta.env` this package reads. */
interface BuildEnv {
  readonly DEV?: boolean;
}

/**
 * Written as the literal `import.meta.env` so Vite's define replacement finds it. Deno has no type
 * for it, hence the expect-error.
 */
// @ts-expect-error: Vite replaces import.meta.env at build time; Deno does not declare it.
const buildEnv: BuildEnv | undefined = import.meta.env;

/** True in dev builds: `import.meta.env?.DEV !== false` (outside Vite it counts as dev). */
export function isDevBuild(): boolean {
  return buildEnv?.DEV !== false;
}

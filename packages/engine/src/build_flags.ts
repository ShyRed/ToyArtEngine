/**
 * Build flags read from Vite's `import.meta.env` (replaced at build time). Outside Vite (Deno tests,
 * tools) `import.meta.env` is undefined, which counts as a dev build.
 *
 * Caveat: a production bundle made by a tool that does not replace `import.meta.env` the way Vite
 * does also counts as a dev build, so it honors `?debug`, `?automation` and installs
 * `window.__toyart`. Build Games with Vite (the sandbox and the `toyart-game` template do), or
 * define `import.meta.env.DEV` as `false` in the other tool. `deno task check:bundle` verifies the
 * sandbox's production bundle.
 *
 * Internal module.
 *
 * @module
 */

/** The part of Vite's `import.meta.env` the engine reads. */
export interface BuildEnv {
  readonly DEV?: boolean;
  readonly VITE_TOYART_AUTOMATION?: string;
  /** "true" in production builds made with `toyartVite({ editor: true })` (M08 §3.2). */
  readonly VITE_TOYART_EDITOR?: string;
  /** Vite's base URL ("/" by default); the browser content source resolves against it (M04 §14.1). */
  readonly BASE_URL?: string;
}

/**
 * Written as the literal `import.meta.env` so Vite's define replacement finds it. Deno has no type for
 * it, hence the expect-error.
 */
// @ts-expect-error: Vite replaces import.meta.env at build time; Deno does not declare it.
const buildEnv: BuildEnv | undefined = import.meta.env;

/**
 * The flags a build env means. Dev build: `env?.DEV !== false`. Automation build:
 * `VITE_TOYART_AUTOMATION === "true"`. Dev tools (owner decision, §8.5): either of them.
 */
export function buildFlagsFromEnv(
  env: BuildEnv | undefined,
): { readonly isDevBuild: boolean; readonly devToolsAllowed: boolean } {
  const isDev = env?.DEV !== false;
  return { isDevBuild: isDev, devToolsAllowed: isDev || env?.VITE_TOYART_AUTOMATION === "true" };
}

/** True in dev builds: `import.meta.env?.DEV !== false` (outside Vite it counts as dev). */
export function isDevBuild(): boolean {
  return buildFlagsFromEnv(buildEnv).isDevBuild;
}

/**
 * Owner decision (§8.5): `window.__toyart` and the `?debug`/`?automation` URL options are honored only
 * in dev builds or automation builds (`VITE_TOYART_AUTOMATION=true`, the e2e build).
 */
export function devToolsAllowed(): boolean {
  return buildFlagsFromEnv(buildEnv).devToolsAllowed;
}

/**
 * True when `env` describes a build that may contain the editor (M08 §3.2, PERF-09): a dev build,
 * an automation build, or a production build with `VITE_TOYART_EDITOR=true`.
 */
export function editorInBuildFromEnv(env: BuildEnv | undefined): boolean {
  return buildFlagsFromEnv(env).devToolsAllowed || env?.VITE_TOYART_EDITOR === "true";
}

/**
 * True when this build may contain the editor: dev, automation, or `VITE_TOYART_EDITOR=true`
 * (M08 §3.2). The editor chunk itself is gated by the literal condition in `editor_loader.ts`.
 */
export function editorInBuild(): boolean {
  return editorInBuildFromEnv(buildEnv);
}

/** Vite's `BASE_URL` ("/" outside Vite): browser Games fetch content from `BASE_URL + contentUrl` (M04 §14.1). */
export function viteBaseUrl(): string {
  return buildEnv?.BASE_URL ?? "/";
}

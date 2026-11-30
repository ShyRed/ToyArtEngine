/**
 * `@toyart/engine/vite`: the public subpath for `vite.config.ts` files (M04 §2). It re-exports
 * `toyartVite` (M07: every plugin a Game needs, in one call), the content plugin and (M06) the
 * no-Game-server plugin from `@toyart/assets/vite` and never reaches a browser bundle; `mod.ts`
 * does not export it.
 *
 * @module
 */

export { toyartContentPlugin, toyartNoGameServerPlugin, toyartVite } from "@toyart/assets/vite";
export type { ToyartContentPluginOptions, ToyartViteOptions } from "@toyart/assets/vite";

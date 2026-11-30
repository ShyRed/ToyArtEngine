/**
 * `@toyart/engine/vite`: the public subpath for `vite.config.ts` files (M04 §2). It re-exports the
 * content plugin and (M06) the no-Game-server plugin from `@toyart/assets/vite` and never reaches a
 * browser bundle; `mod.ts` does not export it.
 *
 * @module
 */

export { toyartContentPlugin, toyartNoGameServerPlugin } from "@toyart/assets/vite";
export type { ToyartContentPluginOptions } from "@toyart/assets/vite";

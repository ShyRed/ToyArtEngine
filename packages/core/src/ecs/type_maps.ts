/**
 * The three type maps every typed string API reads (CORE-01, §3.1 of the M01 contract).
 *
 * Engine packages augment them with `declare module "@toyart/core"`, Game code with
 * `declare module "@toyart/engine"`, and core itself with `declare module "./type_maps.ts"`.
 *
 * Import rule inside core: files that use these maps import them from the package's `mod.ts`
 * (`import type { ComponentTypes } from "../../mod.ts"`), never from this file directly. With
 * TS 6.0.3, augmentations that arrive through two different re-exporting modules (`@toyart/core`
 * from engine packages, `@toyart/engine` from Game code) leave a direct import of this file with
 * a stale copy of the interface, and `ComponentTypes[K]` fails with TS2536 inside core. Importing
 * through `mod.ts` sees the fully merged maps. `engine/src/type_maps_test.ts` guards this.
 *
 * @module
 */

/** Component name -> data type. Every package and Game adds entries by declaration merging. */
// deno-lint-ignore no-empty-interface
export interface ComponentTypes {}
/** Resource name -> value type. */
// deno-lint-ignore no-empty-interface
export interface ResourceTypes {}
/** Event name -> payload type. */
// deno-lint-ignore no-empty-interface
export interface EventTypes {}

/** Every registered-and-augmented Component name. */
export type ComponentName = keyof ComponentTypes & string;
/** Every augmented Resource name. */
export type ResourceName = keyof ResourceTypes & string;
/** Every augmented event name. */
export type EventName = keyof EventTypes & string;

/**
 * Entities (CORE-01): ids, the Entity object type and the spawn data shape.
 *
 * @module
 */

import type { ComponentName, ComponentTypes } from "../../mod.ts";

declare const entityIdBrand: unique symbol;
/** In-memory identity of an Entity in one World: positive, assigned in spawn order from 1, never reused. */
export type EntityId = number & { readonly [entityIdBrand]: true };

/** An Entity: its id plus whichever Components it has. A plain object; print it to see the whole truth. */
export type Entity =
  & { readonly id: EntityId }
  & { readonly [K in ComponentName]?: ComponentTypes[K] };

/** An Entity known to have Components `K`. */
export type EntityWith<K extends ComponentName> = Entity & { readonly [P in K]: ComponentTypes[P] };

/** Deep partial. Primitives and branded ids stay atomic; arrays are replaced whole. */
export type DeepPartial<T> = T extends
  string | number | boolean | bigint | symbol | null | undefined ? T
  : T extends readonly unknown[] ? T
  : { [K in keyof T]?: DeepPartial<T[K]> };

/**
 * Input to `world.spawn` and the exact shape of one Entity in a Level (and later Level/Prefab JSON, M04).
 * Each Component may be partial at any depth: `transform: { position: { y: -0.3 } }`.
 */
export type SpawnData = { readonly [K in ComponentName]?: DeepPartial<ComponentTypes[K]> };

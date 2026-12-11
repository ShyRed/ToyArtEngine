/**
 * Which Impostor species bakes next (REN-39; M21 contract §9.1, §13): the species of the first
 * owner that is drawn (it has Owner Batch instances, M23 §4.3) and whose species is not baked and not waiting for a Generation
 * Cache answer. Play bakes (or asks the cache for) one species per Frame;
 * the Level warm-up bakes until none is left (`ImpostorRenderer.bakePending`). Three-free, so it
 * is tested without a GPU.
 *
 * @module
 */

/** A species' bake state. */
export interface ImpostorBakeState {
  readonly key: string;
  baked: boolean;
  /** "pending" while the Generation Cache lookup runs; the queue skips the species meanwhile. */
  readonly lookup?: "none" | "pending" | "missed";
}

/** An owner as the queue reads it. */
export interface ImpostorBakeOwner {
  readonly species: string;
  /** True once the generated content draws the owner (since M23: it has Owner Batch instances). */
  readonly drawn: boolean;
}

/**
 * The next owner and species to bake, or null when every species with drawn meshes is baked.
 * Species seen for the first time are added to `species` through `create`.
 */
export function nextImpostorToBake<O extends ImpostorBakeOwner, S extends ImpostorBakeState>(
  owners: readonly O[],
  species: Map<string, S>,
  create: (key: string) => S,
): { readonly owner: O; readonly species: S } | null {
  for (let i = 0; i < owners.length; i++) {
    const owner = owners[i];
    let state = species.get(owner.species);
    if (state === undefined) {
      state = create(owner.species);
      species.set(owner.species, state);
    }
    if (state.baked || state.lookup === "pending" || !owner.drawn) continue;
    return { owner, species: state };
  }
  return null;
}

/**
 * True when {@link nextImpostorToBake} would find work: an owner whose meshes are drawn and whose
 * species is new, or not baked and not waiting for a cache answer (the `impostor-bakes` Work
 * Queue, M24 §3.4). Unlike it, adds no species. Allocation-free.
 */
export function hasImpostorToBake<O extends ImpostorBakeOwner, S extends ImpostorBakeState>(
  owners: readonly O[],
  species: ReadonlyMap<string, S>,
): boolean {
  for (let i = 0; i < owners.length; i++) {
    const owner = owners[i];
    if (!owner.drawn) continue;
    const state = species.get(owner.species);
    if (state === undefined || (!state.baked && state.lookup !== "pending")) return true;
  }
  return false;
}

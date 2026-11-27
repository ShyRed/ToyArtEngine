# M04 Assets, Levels and Animation

**Status:** planned · **Depends on:** [M03](m03-style-system.md) · **Features:** 32 · [Roadmap](README.md)

## Goal

Real content flows in: glTF meshes, textures and data assets are referenced by Asset ID, Levels and
Prefabs are JSON files that load, save and migrate, and skinned characters play blended animations
in the toy style.

## Why now

The editor (M08), the server's asset/project storage (M06) and every procedural milestone produce or
consume these formats. The serialization rules (schemas, `formatVersion`, migrations) must exist before
any data is persisted, and Levels are a single Chunk from day one so Open Worlds (M13) reuse the code.

## Scope

| Area               | Feature IDs                                                     | Notes                                                                                                                                   |
| ------------------ | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Registry and loads | AST-01, AST-02, AST-03, AST-04, AST-07, AST-10, AST-12          | Asset IDs, manifest, glTF (Meshopt/Draco), PNG/JPG/WebP/KTX2, data assets, ref counting, progress                                       |
| Tooling and safety | AST-08, AST-09, AST-13, AST-14, AST-16                          | `deno task assets:import`, hot reload, placeholder fallback, FBX/OBJ guidance, dependency graph                                         |
| Levels and Prefabs | WLD-01, WLD-02, WLD-03, WLD-04, WLD-05, WLD-14, WLD-15, CORE-12 | Level format, load/unload, Prefabs with overrides/variants, JSON + MessagePack, migrations, spawn points, persistence flags, stable IDs |
| One code path      | WLD-08, WLD-12                                                  | Chunk Keys and helpers; a Level is exactly one Chunk                                                                                    |
| Skeletal animation | REN-28, ANI-04, ANI-05, ANI-06, ANI-08, ANI-13                  | Skinned/morph rendering, `animator` Component, blend spaces + state machine, clip events, stop-motion stepping, morph tracks            |
| Agent-facing data  | DEV-09, DEV-14, DEV-15, DEV-16                                  | `toyart.inspect()`, `deno task catalog`, JSON Schemas, World state dump                                                                 |

## Deliverables

- `packages/assets` and `packages/world` (Level, Prefab, serialization, migrations, Chunk Keys).
- `deno task assets:import` and `deno task catalog`; generated JSON Schemas under `schemas/` (path fixed here).
- Sandbox Level `assets-demo.level.json` with an imported skinned toy character and Prefab props.

## Exit criteria

- The sandbox loads a Meshopt-compressed skinned glTF character by Asset ID and blends idle/walk/run by
  controller speed; toon material and outlines apply to the skinned mesh.
- Round-trip tests: Entity -> JSON -> Entity and Entity -> MessagePack -> Entity are deep-equal for every
  built-in Component; a `formatVersion` 1 fixture Level migrates to the current version without dropped fields.
- Nested Prefab with an instance override and a Prefab variant spawn correctly by name (tests).
- A missing Asset renders the checker toy block and logs a `TAE` error naming the Asset ID and Entity; an FBX
  file is rejected with conversion instructions.
- `deno task assets:import` converts PNG -> KTX2 and compresses GLB with Meshopt, writes SHA-256 hashes to
  the manifest, and a second run changes nothing.
- Editing a Level JSON on disk updates the running sandbox within 1 s without a page reload.
- Chunk Key helpers are tested for negative coordinates and positions beyond 1e7 m.

## Demo

Drop a new GLB into the sandbox content folder, run the import task and see it appear in the running
Level; walk the animated character between Prefab props; dump the World state from the console.

## Dependencies

M03 (toon material and outlines for skinned meshes, Style Presets as data assets).

## Risks / open questions

- KTX2/Basis encoding and Meshopt compression without Node: use WASM encoders through Deno or bundled
  native CLIs (`basisu`, `gltfpack`)? Decide and record the choice in `packages/assets/README.md`.
- Draco and Basis decoders must load lazily from workers under Vite; check bundle sizes against PERF-03.
- Migration discipline: every Component schema change needs a migration and a fixture (QA-09 in M06).

## Related ADRs

[0006](../adr/0006-code-first-authoring-with-json-assets.md), [0018](../adr/0018-asset-formats-and-3d-first-representation.md),
[0005](../adr/0005-in-house-data-first-ecs.md), [0015](../adr/0015-float64-positions-and-floating-origin.md),
[0016](../adr/0016-chunk-grid-streaming.md). Spec: `docs/art-style/asset-authoring.md`.

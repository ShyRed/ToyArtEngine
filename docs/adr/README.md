# Architecture Decision Records

Why ToyArtEngine is built the way it is. Format and rules: [0001](0001-record-architecture-decisions.md).
Glossary: [CONTEXT.md](../../CONTEXT.md). To change a decision, add a new ADR that supersedes the old one.

| ADR                                                                     | Decision                                                               | Status                                                |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------- |
| [0001](0001-record-architecture-decisions.md)                           | Record architecture decisions as ADRs                                  | Accepted                                              |
| [0002](0002-single-monorepo.md)                                         | Single monorepo for engine, server, protocol and templates             | Accepted                                              |
| [0003](0003-deno-frontend-toolchain.md)                                 | Deno 2 as the frontend toolchain                                       | Accepted                                              |
| [0004](0004-threejs-webgpu-renderer.md)                                 | three.js WebGPURenderer with TSL node materials                        | Accepted                                              |
| [0005](0005-in-house-data-first-ecs.md)                                 | Small in-house ECS with plain-data components                          | Accepted                                              |
| [0006](0006-code-first-authoring-with-json-assets.md)                   | Code-first authoring with JSON data assets                             | Accepted (`version` field wording superseded by 0042) |
| [0007](0007-rapier-physics-for-all-perspectives.md)                     | Rapier 3D for all perspectives, axis locks for 2.5D                    | Accepted (buffer default superseded by 0030)          |
| [0008](0008-distributed-authority-multiplayer.md)                       | Distributed Authority for multiplayer                                  | Accepted                                              |
| [0009](0009-csharp-native-aot-backend.md)                               | C# .NET 10 Native AOT backend owns all server concerns                 | Accepted                                              |
| [0010](0010-schema-first-messagepack-protocol.md)                       | Schema-first wire protocol with MessagePack                            | Accepted                                              |
| [0011](0011-sqlite-with-handwritten-repositories.md)                    | SQLite with hand-written repositories                                  | Accepted                                              |
| [0012](0012-html-css-ui-with-preact-editor.md)                          | All UI in HTML/CSS; editor with Preact + signals                       | Accepted                                              |
| [0013](0013-one-style-system-two-presets.md)                            | One toy art style system with two presets                              | Accepted                                              |
| [0014](0014-nuget-only-distribution.md)                                 | NuGet-only distribution, lockstep versions                             | Accepted                                              |
| [0015](0015-float64-positions-and-floating-origin.md)                   | float64 World Positions with a Floating Origin                         | Accepted                                              |
| [0016](0016-chunk-grid-streaming.md)                                    | Fixed-size Chunk grid streamed by distance rings                       | Accepted                                              |
| [0017](0017-critical-server-cosmetic-client-generation.md)              | Critical generation in C# on server, cosmetic in TS on client          | Accepted                                              |
| [0018](0018-asset-formats-and-3d-first-representation.md)               | Import formats and 3D-first representation                             | Accepted                                              |
| [0019](0019-action-based-input.md)                                      | Action-based input with stacked Binding Contexts                       | Accepted                                              |
| [0020](0020-multiplayer-scale-and-tick-model.md)                        | Rooms, shared Open Worlds, 20 Hz tick, single process                  | Accepted                                              |
| [0021](0021-server-always-present-and-csharp-rule-handlers.md)          | Server always present; C# only for critical logic                      | Accepted                                              |
| [0022](0022-in-place-lazy-loaded-editor.md)                             | In-place, lazily loaded editor that saves to the server                | Accepted                                              |
| [0023](0023-target-dotnet-11.md)                                        | Target .NET 11                                                         | Accepted                                              |
| [0024](0024-component-typing-and-registration.md)                       | Component typing and registration through Plugins                      | Accepted                                              |
| [0025](0025-system-context-phases-and-deferred-structural-changes.md)   | System context, phases and deferred structural changes                 | Accepted                                              |
| [0026](0026-seeded-prng-and-seed-derivation-shared-by-ts-and-csharp.md) | Seeded PRNG and seed derivation shared by TS and C#                    | Accepted                                              |
| [0027](0027-actionable-errors-and-error-code-ranges.md)                 | Actionable errors and error-code ranges                                | Accepted (TAE79xx range amended by 0038)              |
| [0028](0028-rapier-compat-build-loaded-on-demand.md)                    | Rapier compat build loaded on demand through an async Plugin load hook | Accepted                                              |
| [0029](0029-character-controllers-on-rapier-kcc-with-intent-data.md)    | Character Controllers on Rapier's KCC, driven by pure intent data      | Accepted                                              |
| [0030](0030-jump-buffer-default-120-ms.md)                              | Jump buffer default 120 ms (supersedes ADR 0007's buffer default)      | Accepted                                              |
| [0031](0031-input-recording-format-and-determinism-checks.md)           | Input recording format v1 and same-build determinism checks            | Accepted                                              |
| [0032](0032-camera-rig-state-ownership.md)                              | Camera rig state ownership                                             | Accepted                                              |
| [0033](0033-style-is-a-tick-evaluated-channel-vector.md)                | Style is a Tick-evaluated channel vector                               | Accepted                                              |
| [0034](0034-one-toy-uber-material.md)                                   | One toy uber-material for every Material Family                        | Accepted                                              |
| [0035](0035-quality-presets-are-the-only-rebuild-trigger.md)            | Quality Presets are the only rebuild trigger                           | Accepted                                              |
| [0036](0036-outline-methods.md)                                         | Outline methods: inverted hulls everywhere, edge pass on high          | Accepted                                              |
| [0037](0037-visual-regression.md)                                       | Visual regression with a committed manifest and an OKLab comparator    | Accepted                                              |
| [0038](0038-generators-and-procedural-detail.md)                        | Generators in `@toyart/procgen`, procedural detail as GPU TSL          | Accepted                                              |
| [0039](0039-style-presets-as-json-assets.md)                            | Style Presets as JSON assets with a generated schema                   | Accepted (schema location superseded by 0049)         |
| [0040](0040-feel-as-derived-visual-tick-data.md)                        | Feel as derived visual Tick data                                       | Accepted                                              |
| [0041](0041-analytic-gpu-particles.md)                                  | Analytic GPU particles                                                 | Accepted                                              |
| [0042](0042-data-documents-canonical-json-and-migrations.md)            | Data Documents, canonical JSON and migrations                          | Accepted                                              |
| [0043](0043-stable-entity-ids-and-document-references.md)               | Stable Entity IDs and document references                              | Accepted                                              |
| [0044](0044-prefab-instances-overrides-variants-and-nesting.md)         | Prefab instances, overrides, variants and nesting                      | Accepted                                              |
| [0045](0045-asset-ids-sidecars-projects-and-a-three-free-registry.md)   | Asset IDs, sidecars, projects and a three-free registry                | Accepted                                              |
| [0046](0046-wasm-import-toolchain-with-committed-outputs.md)            | WASM import toolchain with committed outputs                           | Accepted                                              |
| [0047](0047-skeletal-animation-as-visual-tick-data.md)                  | Skeletal animation as visual Tick data                                 | Accepted                                              |
| [0048](0048-levels-are-one-chunk-document.md)                           | Levels are one Chunk document                                          | Accepted                                              |
| [0049](0049-generated-json-schemas-and-the-engine-catalog.md)           | Generated JSON Schemas and the engine catalog                          | Accepted                                              |
| [0050](0050-tick-holds-for-asynchronous-level-loads.md)                 | Tick holds for asynchronous Level loads                                | Accepted                                              |

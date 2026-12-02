# Stream E notes (engine, apps, CI, docs)

- Implementation note (E): `packages/physics/src/critical/critical_colliders.ts` exports
  `heightfieldFromTerrain`, `proxyCollider` and `wallBoxes` plus the types `ColliderData`,
  `HeightfieldOptions` and `WallBox`. `proxyCollider` lifts each shape by half its height
  (`offset.position.y`: box `size.y / 2`, sphere `radius`, capsule `height / 2`) because a Gameplay
  Object's position is where it stands on the ground (§8.3); the contract does not say where the
  shape sits. A `stride` that does not divide `samples − 1` falls back to 1.
- Implementation note (E): `engine.criticalContent` and a second System, `engine.criticalHold`
  (`postTick`, after `physicsWriteback`, before `core.hierarchy`), are created in
  `generation_wiring.ts` next to `engine.kitColliders`. Holding and lifting need Tick timing (§13.4
  "each Tick"), so they are their own System. `apps/sandbox/src/hello_level_test.ts`'s
  `printSystems()` table gains both rows. The change step (`critical_sync.ts`, `critical_build.ts`,
  `critical_setting.ts`) loads with the generation code (`generation_glue.ts`), like the Kit Grid
  colliders, so it stays out of a Game's eager chunks.
- Implementation note (E): the hold timeout counts simulated Ticks (`tick × fixedDelta`), so it
  is 10 s of play; a hold starts when a Level load (or a newly set Level Recipe) needs Critical
  Data and the first held Tick records each character's position. "Characters the client owns or
  simulates" are `characterController` Entities without `netRemote`.
- Implementation note (E): runtime Entity names are `critical levelRecipe`, `critical terrain`,
  `critical object`, `critical wall` and `critical kitGrid`; one wall Entity per merged box (a
  `collider` holds one shape). The Level Recipe Entity's cosmetic overrides are updated in place
  when only overrides change, so colliders and Entities stay (invariant 6).
- Implementation note (E): the setting type is `LevelRecipeSettingData` in
  `packages/engine/src/critical/critical_runtime.ts` (exported from `@toyart/engine`), the same
  shape as `@toyart/world`'s `LevelRecipeSetting` of stream D; at integration it can become an alias
  of that type. The engine reads `level.document.settings.recipe` defensively (`readLevelRecipeSetting`)
  because Level format v4 is stream D's. Code Levels (no document) use Chunk (0, 0).
- Implementation note (E): `game.critical.preview` calls `room.realtime.sendCriticalParams(level,
  setting)` (stream D, §11.2) through a structural check; it passes the Room's Level key
  (`room.info.level`) and the setting with record overrides. Without that method, or offline, it
  rejects with TAE9023. Integration: confirm the signature and drop the structural cast.
- Implementation note (E): the `criticalData` Resource is stream D's; the engine reads it only
  when registered (`criticalStoreOf`). Tests use two seams of `critical_runtime.ts`:
  `useCriticalDataStore(world, store)` and `useCriticalConnectivity(world, probe)`
  (`critical_test_kit.ts` has an in-memory store). Connectivity comes from the realtime glue:
  offline (no glue or status offline), connecting, or in a Room.
- Implementation note (E): the editor seam of §14 for the working Level settings is
  `setWorkingLevelRecipe(world, setting | undefined)`; the Editor Host (`editor_host.ts`) gains
  `criticalPreview(setting)` and `setWorkingLevelRecipe(setting)` (`loadEditState` resets it to the
  document's). Stream F's Generation section calls `host.setWorkingLevelRecipe` on each change of
  the working `settings.recipe` (M08 has no general path that pushes working settings to the
  engine; the contract's "same path as settings.style" does not exist). Automation adds
  `__toyart.critical.setWorking(setting?)` for the e2e cosmetic check.
- Implementation note (E): TAE7918 and TAE7919 are logged by `engine.criticalContent` when the
  setting changes (warn level, through the System logger). Unknown visual Recipes of Gameplay
  Objects log TAE7918 once per name with no candidates and keep the collider.
- Implementation note (E): `heightAt` and `spawnPoints` of `game.critical` sample the terrain with
  core's `terrainHeightAt` over `current()` rather than `CriticalDataStore.heightAt`, so they do not
  depend on stream D's store implementation.
- Implementation note (E): sandbox content. `yard.sample` uses the shipped presets `tree.round-oak`,
  `rock.boulder` (no `rock.pebble` exists; a boulder matches the 0.5 m sphere), `grass.tuft` and
  `flower.daisy`; `floorKit` is `kit.stone-path` (the layout default `kit.path` is not shipped) and
  `wallKit` `kit.hedge`. Chests have no visual Recipe (no chest preset ships), so they are proxy
  colliders only. The Level's camera rig is `follow` (`thirdPerson` is not a `LevelCameraRig`). The
  Level and the template's `yard.level.json` are written as format 4; `assets.manifest.json` and
  `content/schemas/` of both Projects are not regenerated here (they need stream D's format v4 and
  `terrainDressing`): the integrator runs `deno task assets:import` and `deno task codegen`.
- Implementation note (E): the template's `client/main.ts` reads `?level=` (the engine has no such
  URL option) so the smoke can open `/?level=level.yard`. The smoke check reads the character's
  feet (`y − characterController.height / 2`) against `critical.heightAt`, because the transform is
  the capsule centre; the browser part is `tools/template/template_smoke_critical.ts`
  (`template_smoke.ts` was already over 300 lines), the pure check `criticalYardProblems` is in
  `template_smoke_checks.ts` with a unit test.
- Implementation note (E): `critical.e2e.ts` changes `terrain.amplitude` through
  `__toyart.critical.preview` (what the Generation section calls) instead of driving stream F's UI,
  and the cosmetic change through `__toyart.critical.setWorking`. It was type-checked, not run (the
  DevHost needs streams A–D).
- Implementation note (E): CI. The `dotnet` job's NuGet cache key gains `runner.arch` (x64 and
  arm64 Linux runners would otherwise share a key) and the NuGet upload runs on `ubuntu-latest`
  only, like format and pack. `e2e_shards_test.ts` derives the shards from `ci.yml`, so only
  `ci.yml` changed (new shard `critical`, added to the last shard's skip list and to the .NET setup
  conditions).
- Implementation note (E): `tools/toolchain/critical_boundary_test.ts` skips its catalog checks
  with a console warning when `schemas/critical-generators.json` (stream B) is missing; the
  `IntNoise`/`Fixed16`/`layoutRooms`/`placeObjects` scan always runs.
- Implementation note (E): `docs/features.md` has no status column (statuses live on the
  milestone page, which the main session updates), so it is unchanged.
- Implementation note (E): two checks fail in this worktree until integration, by design of the
  stream split: `tools/catalog_test.ts` (the engine catalog lists the new Systems
  `engine.criticalContent` and `engine.criticalHold`; `schemas/engine-catalog.json` is the
  integrator's to regenerate) and `tools/assets/import_test.ts` "assets:check" (the new sandbox and
  template Levels are format 4 and the new Recipes need stream D's `terrainDressing`; manifests are
  regenerated with `deno task assets:import` at integration).

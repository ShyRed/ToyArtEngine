# M20 Local Co-op

**Status:** done · **Depends on:** [M05](m05-ui-layer.md), [M10](m10-authority-actions-saves.md) · **Features:** 7 · [Roadmap](README.md)

## Delivered

Two to four Local Players on one device. Each Player owns one full Input (slot 0 is the existing
`input` Resource; slots 1–3 come from the lazy `@toyart/input/local` driver) and exclusive devices:
a gamepad, the keyboard and mouse, or a keyboard half. A Player drops in by pressing a button on an
unused device and is joined in that Frame; a lost gamepad pauses that Player (or the whole Game)
with a reconnect prompt; menus answer to their Menu Owner. The Group Camera (`groupCamera`,
`frameGroup`) frames every Local Player Character from Tick state, pulls back up to its zoom-out
limit and then keeps the group in frame by `push` or `catchUp`. The engine spawns a Character per
slot with the Level patches of Player 1, places respawns near the group (`respawnNearGroup`), and
draws Player Colours, corner HUD panels, badges and off-screen arrows; rumble goes to that
Player's own pad. Input Recording format 2 stores one stream per Player, and `replayRecording`
replays code and document Levels. Protocol v5 seats Local Players as guest seats of one
connection, counted against the Room limits, with no Save of their own. The sandbox co-op yard
(`?level=coopYard`), the demo (two Players on the Tabletop and Shelf 1) and the template (a
commented `localPlayers` option and a pause-menu Leave button) use it. The guide is
[docs/local-coop.md](../local-coop.md); the binding contract with every deviation is
[m20-runtime-api.md](../architecture/m20-runtime-api.md), its exit criteria map to tests in §15.1,
and ADRs 0100–0102 record the decisions.

## Goal

Two to four Players on one device, sharing one screen and one camera, as in party games and
platformers: each Local Player joins with their own gamepad (or the keyboard) and gets a Player
Character, a colour and a HUD panel. The Group Camera pulls back as they spread out, then keeps
stragglers in frame. True split-screen (a viewport per Player) is not planned.

## Why now

Local Players need input per Player (M05 left the seams: `GamepadAdapterOptions.acceptPad` and
`resolveUiInput`), and they join Rooms as several Players on one connection, which needs the
ownership and Player lifecycle of M09 and M10. The Gameplay Kit and the starter Games (M16) should
be built with local co-op in mind, so M20 finishes before M16. The Group Camera has no multiplayer
dependency and can land earlier as a single-Player camera.

## Scope

| Area                 | Feature IDs    | Notes                                                                                                          |
| -------------------- | -------------- | -------------------------------------------------------------------------------------------------------------- |
| Local Players        | INP-17, INP-18 | Devices per Player through `acceptPad`, `playerInput.slot`, drop-in join and leave, device loss per Player     |
| Group Camera         | REN-32         | Group centre, spread-based pull-back up to a zoom-out limit, keep-in-frame rule; side-scroller, three-quarter  |
| Spawns and feel      | GPK-15, UI-18  | A Player Character per slot, respawn near the group, Player colours, per-Player HUD, off-screen arrows, rumble |
| Rooms and recordings | NET-31, QA-20  | Several Players per connection; one Input Recording stream per Local Player                                    |

## Deliverables

- Local Players in `packages/input` (one input view per Player; menus routed through `resolveUiInput`).
- The Group Camera rig in `packages/render`, with tests for the pull-back curve and the keep-in-frame rule.
- Per-Player spawns, respawn and HUD helpers in the engine; multi-stream Input Recordings.
- A demo slice: two Players on the Tabletop and Shelf 1 with two gamepads, or a gamepad and the keyboard.

## Exit criteria

- Two fake gamepads drive two Player Characters independently in a headless test; pad 1's buttons never
  reach Player 2.
- Pressing a button on an unused gamepad joins a Player within one Frame; unplugging it pauses that
  Player with a prompt, and plugging it back in resumes.
- With two Players moving apart, the camera pulls back smoothly up to its limit and then keeps both in
  frame (table test of the framing over recorded positions).
- A two-Player Input Recording replays to the same end state headless.
- Two Local Players join a Room on one connection; the server counts two Players against the Room limit.

## Demo

Two Players wind up their toys on the Tabletop: the camera pulls back as one runs ahead, the one left
behind respawns beside the other, and each Player's parts counter sits in their own HUD corner.

## Feature status

From the [M20 runtime API contract](../architecture/m20-runtime-api.md), confirmed against the
code and tests on the milestone branch (deviations are Implementation notes in the contract).
Deferred parts follow contract §16.

| Feature | Status                                                                                                                                                                                                                                                                                             |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| INP-17  | Implemented (one `InputRuntime` per slot, exclusive devices, slot 0 pinning, keyboard halves, `playerInput` v2 `slot`, `haptics.play({ slot })`; `device_assignment_test.ts`, `local_players_resource_test.ts`, `two_pads_test.ts`)                                                                |
| INP-18  | Implemented (drop-in join in the pressed Frame, leave, Device Loss with `pausePlayer` or `pauseGame`, Menu Owners through `resolveUiInput`; `join_watcher_test.ts`, `device_loss_test.ts`, `device_lost_test.ts`, `menu_owner_test.ts`, `coop.e2e.ts`)                                             |
| REN-32  | Implemented (`groupCamera` and `groupCameraTarget`, pure `frameGroup` with the Anchor Subset, the `groupFraming` Resource, the `push` and `catchUp` Keep-in-Frame Rules, TAE2016; `group_framing_test.ts`, `group_follow_test.ts`, `keep_in_frame_test.ts`, three allocation gates)                |
| GPK-15  | Implemented (a Character per slot with Player 1's Level patches, Spawn Points per slot, `respawnNearGroup`, TAE9029; `slot_spawns_test.ts`, `demo_coop_test.ts`)                                                                                                                                   |
| UI-18   | Implemented (Player Colours checked under three colour-vision simulations, HUD panels, badges, off-screen arrows, the co-op style sheet; `local_player_colors_test.ts`, `player_hud_test.ts`, `coop_markers_test.ts`, `local_coop_css_test.ts`)                                                    |
| NET-31  | Implemented (protocol v5 messages 40–43, `playerId` on ownership, Game Actions and Entity messages, guest seats keyed `accountId#<seat>`, Room and World limits count Players, no Save for guest seats; `LocalPlayerSeatTests.cs`, `LocalPlayerSeatFlowTests.cs`, `local_coop_room_test.ts`)       |
| QA-20   | Implemented (Input Recording format 2 with `localPlayers[]`, v1 migration, the multi-stream recorder and replayer, `replayRecording` for document Levels; `input_recording_v2_test.ts`, `local_recording_test.ts`, `replay_coop_test.ts`, the coop-yard case in `apps/sandbox/src/replay_test.ts`) |

## Dependencies

M05 (Binding Contexts, Screens, the input seams), M10 (ownership, Player lifecycle, Saves).

## Verification record

Local runs at the final state after review fixes (Windows 11, Deno 2.9.5, .NET SDK 11.0.100,
Playwright Chromium with SwiftShader).

| Command                                        | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TOYART_E2E=1 deno task verify`                | TypeScript part: format check, lint, check, 5,018 TS tests, `test:alloc` (53 gates), `codegen:check`, assets checks, `procgen:preview --all`, build, `check:bundle`, and all 32 e2e tests (`coop.e2e.ts` included). C# format check, build and 1,353 tests: passed                                                                                                                                                                                                                                                                                                                    |
| Recheck after the browser-check fixes          | check, format check, lint, 5,021 TS tests, assets and codegen checks, build, `check:bundle`, and the `coop` and `demo` e2e files: passed                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `deno task check:bundle`                       | Pass: eager chunks +75.4 kB (sandbox) and +73.1 kB (demo) gzip since M05, under the 76 kB cap raised in M20                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `dotnet pack -c Release -o artifacts/packages` | Passed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `deno task template:smoke --mode run`          | Passed in 63 s (a first run failed only because the sandbox dev server held Vite's port 5173)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Browser check                                  | Sandbox `?level=coopYard` through `deno task dev`: Player 2 joins with no device and is seated in the Room as a guest (Net panel "2 Players"); walking apart under `push` holds both Players about 20 m apart just inside the limit (distance 47.9 of 50.4 m), with no respawn. Demo through `deno task dev:demo`: two Players on the Tabletop with P1/P2 badges and a parts counter in each HUD corner. No console errors. The check found two problems, both fixed: the yard used a palette slot `white` that no Style Preset has (error colour), and the co-op chips had no styles |
| `deno task template:smoke --mode aot`          | Not run locally (no Visual Studio C++ tools); left to the CI `template-aot` job                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

The exit criteria map to their tests in §15.1 of the
[M20 runtime API contract](../architecture/m20-runtime-api.md).

## Open issues

- Nobody has played with real hardware: two physical gamepads, both keyboard halves on one
  keyboard (key rollover), and unplugging a pad mid-game are covered only by fake pads in unit
  tests and `coop.e2e.ts`. Playing the demo with two pads is a manual check.
- The eager chunks grew to +75.4 kB gzip since M05; the cap went from 64 kB to 76 kB with the
  reason in `apps/sandbox/check_production_bundle.ts`. The co-op driver, runtime and style sheet
  are lazy; the eager part is the `localPlayers` Resource and events, the Group Camera Components
  and framing types, the engine glue and facade, and the protocol v5 net client. The next
  milestone that adds startup code needs a lazy split first (account Screens, net code used only
  after a Room join).
- In the browser the Tick framing takes its aspect from the last canvas size, so `push` and
  `catchUp` can differ between window sizes; recordings are made headless at 16:9 (ADR 0101).
- Under `push` a top-down Character pressing against a side edge slides slowly along it, because
  the frame narrows toward the camera.
- A repeated `AddLocalPlayer` for a seat the server already applied answers with the Character's
  last accepted server pose, so that Character may snap once.
- `game.localPlayers.hud()` returns `HTMLElement`; Game code that uses `@toyart/ui` widgets on it
  casts once (the demo's `player_parts.ts`).
- The off-screen arrow's number turns with the arrow; the sandbox co-op panel covers the left
  edge of the yard.
- `local_player_driver.ts`, `group_framing.ts` and `screen_controller.ts` are over the ~300-line
  guideline (DEV-06 exceptions).
- Deferred per contract §16: per-seat Bindings and Saves for Players 2–4, signed-in guest seats,
  Player Colours on Remote Copies, per-Player Style and Music Zones, touch for more than one
  Player.

## Risks / open questions

- An ADR that separates Player, Account and connection is due before the M06 and M09 contracts, so
  several Local Players can share one connection and one Account (or a guest seat each).
- Two Players on one keyboard are limited by key rollover; the left-hand and right-hand Binding
  Presets exist since M05.
- How far the camera may pull back depends on the Perspective; the limit is set per Game.

## Related ADRs

[0019](../adr/0019-action-based-input.md), [0052](../adr/0052-binding-contexts-own-their-actions.md)

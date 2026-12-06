# M20 runtime API contract

- Status: accepted for implementation; **binding for M20** (milestone [M20 Local Co-op](../roadmap/m20-local-coop.md)). Where it disagrees with the M01–M15 contracts, this document wins.
- Date: 2026-12-06
- Toolchain: unchanged from M15 (Deno 2.9.5, .NET SDK 11.0.100). No new npm or NuGet package.

Several engineers implement M20 against this document **in parallel**. It fixes Local Players
(one Input per Player with its own devices), drop-in join, leave and device loss, Menu Owners, the
Group Camera and its keep-in-frame rule, per-slot Player Characters with respawn near the group,
Player colours, per-Player HUD panels, off-screen arrows and rumble, Input Recordings v2 with one
stream per Local Player, guest seats on one connection (protocol v5), the engine wiring, the
sandbox co-op yard, the demo slice, error codes and test locations. The M01–M15 contracts stay
binding for everything this document does not change. Terms follow [CONTEXT.md](../../CONTEXT.md);
the terms M20 adds are listed in §15.3.

Approach in one paragraph: **one Input per Local Player, one camera for all of them.** Each Local
Player owns a complete `Input` (Actions, Axes, Binding Contexts, Bindings, Active Device,
modifiers, recorder) fed only by the devices assigned to that Player; slot 0's Input is the
existing `input` Resource, so every M01–M15 reader keeps working, and a Game with one Player
behaves exactly as before (ADR 0100). A Player Character names its Local Player in
`playerInput.slot`. Pressing a button on an unused device joins the next free slot within the
Frame; a lost gamepad marks that Player `deviceLost` and its Input goes neutral until a gamepad
claims the slot again. Menus answer to the Player who opened them. The Group Camera computes its
framing from the Players' positions every Tick (pure, deterministic), pulls back up to a limit, and
then applies a keep-in-frame rule (`push` at the frame edge, or `catchUp`: stragglers respawn
beside the group); the render rig smooths that framing (ADR 0101). Online, extra Local Players join
the Room as guest seats of the primary Player's connection and count against the Room limit
(ADR 0102).

How to read the signatures: same rules as M01–M15 (code blocks are the public contract; MUST and
"fails with TAEnnnn" are binding and tested; **TUNED** numbers live in one named constant).

## Contents

0. Decisions at a glance
1. Invariants
2. Packages, exports, layering, bundle and file layout
3. Local Players in `@toyart/input` (INP-17)
4. Join, leave and device loss (INP-18)
5. Menu Owners and UI routing (INP-18)
6. Haptics per Player (UI-18)
7. Input Recordings v2 (QA-20)
8. The Group Camera (REN-32)
9. Player Characters per slot, spawns and respawn (GPK-15)
10. Player colours, HUD panels, off-screen arrows (UI-18)
11. Several Players per connection (NET-31)
12. Engine wiring: options, `game.localPlayers`, Systems, automation, console
13. Sandbox co-op yard, demo slice, template
14. Errors
15. Tests, exit criteria, streams, ADRs, docs
16. Deferred

---

## 0. Decisions at a glance

| Question                 | Decision                                                                                                                                                                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit of per-Player input | One full `InputRuntime` per Local Player (slots 0–3). Slot 0 is the `input` Resource; slots 1–3 are created on join and disposed on leave                                                                                             |
| Device ownership         | Exclusive per Player: a gamepad (by `getGamepads()` index), the whole keyboard + mouse, a keyboard half (a Binding Preset), or touch (slot 0 only). Alone, slot 0 reads every device as before (`device: { kind: "any" }`)            |
| Pinning                  | When a second Player joins, slot 0 is pinned to the device kind it last used (its last pad, the keyboard, or touch); back to one Player, it returns to `any`                                                                          |
| Join                     | While `localPlayers.joining` and below `max`: a face button or Start on an unassigned gamepad, a `menuConfirm` key on an unheld keyboard, or (with `keyboardSplit`) Enter for a right-hand keyboard Player. Lowest free slot          |
| Join timing              | Detected in `input.poll`; the Player exists (and its event fires) in the same Frame; its Input latches from the next `input.latch`, which is its `joinTick`. The joining press is suppressed until released                           |
| Device loss              | An assigned gamepad that disappears → `deviceLost`, Input released and neutral; the next button press on an unassigned gamepad restores the lowest `deviceLost` slot (any pad index). Joins wait while a slot is lost                 |
| Lost-device policy       | `deviceLost: "pausePlayer"` (default: neutral intent + a prompt in that Player's HUD corner) or `"pauseGame"` (holds Ticks with a modal prompt)                                                                                       |
| Menus                    | The Player whose press opened a Screen is its **Menu Owner**: navigation, confirm, back and Glyphs read the owner's Input; the Screen's context is pushed on the owner's Input and `blocked` on every other Local Player's Input      |
| Player Character         | `playerInput` Component v2 gains `slot` (0–3, default 0; migration from v1). `engine.playerIntent` fills each `characterIntent` from `localPlayers.input(slot)`; an unjoined or lost slot gives neutral intent                        |
| Group Camera             | `groupCamera` Component on the camera Entity; targets are every Entity with `playerInput` plus `groupCameraTarget` Entities. Works with the `threeQuarter` and `sideScroller` rigs only                                               |
| Framing                  | Pure `frameGroup()` (render, three-free): weighted centre, required distance to fit every target with a margin, clamped to `[minDistance, maxDistance]`; computed per Tick by engine glue, smoothed by the rig per Frame              |
| Keep-in-frame            | At the limit: `push` clamps outward movement intent at the frame edge; `catchUp` respawns a Player outside the frame for `catchUpSeconds` beside the group. The anchor subset is chosen by `progress` axis, then lowest slot          |
| Spawns                   | On join the engine spawns the Player Character Prefab for the slot beside the group (ground-checked); on leave it despawns it. `respawnNearGroup(world, entity)` is public for Game respawn rules                                     |
| Colours and HUD          | `LOCAL_PLAYER_COLORS` (4, contrast- and colour-blind-checked, each paired with its number), CSS `--toy-player-1..4`; `localPlayers.hud(slot)` panels in the corner Overlay Slots; off-screen arrows; a "P2" badge over each Character |
| Rumble                   | `haptics.play(effect, { slot })` rumbles that Player's gamepad; without `slot`, the M02 behaviour (last used pad)                                                                                                                     |
| Recordings               | Input Recording format v2: the top-level streams are slot 0 (v1 files are valid v2 after a no-op migration); `localPlayers[]` adds one stream per extra slot with `joinTick`, optional `leaveTick` and its devices                    |
| Online                   | Protocol v5: `AddLocalPlayer`/`LocalPlayerAdded`/`LocalPlayerRefused`/`RemoveLocalPlayer`; a `playerId` field appended to the ownership, Game Action and Entity messages; guest seats count against `MaxPlayersPerRoom`/`World`       |
| Guest seat Saves         | Session-only: a guest seat has no Player Save and no persisted inventory; its Edit Layer edits persist with the Game World as usual (ADR 0102)                                                                                        |
| Bundle                   | The co-op runtime (assignment, join detection, loss, recording v2 streams, spawns, keep-in-frame, HUD, arrows) is behind one `import()`, loaded only when `localPlayers.max > 1` or a v2 recording with streams replays               |

### 0.1 Considered and not adopted

- **One `Input` with per-pad control names (`Gamepad1.South`).** Every Binding, preset, Glyph and
  rebinding UI would need a Player dimension; one Input per Player reuses all of M01–M05 as is.
- **Split-screen.** Not planned (roadmap, M20 page).
- **Freezing a lost Player's Character in physics.** Neutral intent is enough; physics bodies keep
  their normal rules (a lost Player still falls and can be pushed).
- **A new `group` value in `camera.rig`.** Would bump the `camera` Component and duplicate the two
  rigs; a separate `groupCamera` Component composes with the existing rigs.
- **Persisting guest seats as sub-Accounts.** Needs account UI and a merge policy; deferred (§16).

---

## 1. Invariants

1. M01–M15 invariants hold. Every M01–M15 test, Input Recording, Visual Baseline and allocation
   gate passes unchanged. With `localPlayers.max` 1 (the default) nothing observable changes:
   same Input, same Bindings, same haptics routing, same State Hashes.
2. Nothing in an eager module statically imports the co-op runtime (§2.3). Headless Games with
   `max` 1 never load it.
3. A device feeds at most one Local Player at a time while two or more Players are joined. A press
   on pad A never reaches the Input of a Player who does not own pad A (exit criterion 1).
4. Joins, leaves, device loss and restoration are applied in Frame phases or at the very start of
   `input.latch`; Binding Context routing never changes inside a Tick (ADR 0052 stands per Input).
5. Everything Tick code reads about Local Players (which slots exist, `joinTick`, neutral input of
   lost Players, the Group Camera's Tick framing, keep-in-frame clamps and catch-up respawns) is a
   function of recorded input and simulation state, so a multi-Player Input Recording replays to
   the same State Hash headless.
6. The Group Camera's render smoothing is presentation only (render state, never read by Tick
   code).
7. Per-Frame co-op work in steady state (assignment checks, loss checks, framing, HUD binds,
   arrows) allocates nothing on the main thread (PERF-05); joining and leaving may allocate.
8. Server: every Player of a connection is a full Player for ownership, Interest Management, Room
   limits and Rule Handlers; a connection never carries more than 4 Players.

---

## 2. Packages, exports, layering, bundle and file layout

### 2.1 Exports

| Specifier             | File                      | Loaded | M20 additions                                                                                                                                                                                             |
| --------------------- | ------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@toyart/input`       | `packages/input/mod.ts`   | eager  | Types of §3 (`LocalPlayers`, `LocalPlayer`, `LocalPlayerSlot`, `LocalPlayerDevice`, ...), `LOCAL_PLAYER_MAX`, the `localPlayers` Resource facade, events of §4.5, `HapticPlayOptions`, recording v2 types |
| `@toyart/input/local` | `packages/input/local.ts` | lazy   | `installLocalPlayerDriver(world, options)` (§3.4): assignment, join detection, loss, per-slot runtimes and adapters, multi-stream recording and replay                                                    |
| `@toyart/render`      | `packages/render/mod.ts`  | eager  | `GroupCamera` and `GroupCameraTarget` Components, `frameGroup`, `GroupFraming*` types, `GROUP_CAMERA_DEFAULTS` (§8)                                                                                       |
| `@toyart/ui`          | `packages/ui/mod.ts`      | eager  | `LOCAL_PLAYER_COLORS`, `localPlayerColor`, `ScreenPushOptions.player`, `ScreenEntry.player` (§5, §10); the HUD panel and arrow widgets are in the lazy engine chunk                                       |
| `@toyart/engine`      | `packages/engine/mod.ts`  | eager  | `LocalPlayersOptions`, `game.localPlayers` (`LocalPlayersApi`), `respawnNearGroup`, re-exports of the above                                                                                               |

`@toyart/input/local` is registered wherever `@toyart/procgen/sfx` is (the package `deno.json`,
Client Sync's package list and import map, `templates/check.deno.json` and the template's Managed
Imports).

### 2.2 Layering

Unchanged edges. `input` imports only `core`. `render` keeps importing no physics: the engine's
co-op glue reads Player positions and applies clamps and teleports through the existing physics
seams. `ui` still reads input only through `resolveUiInput` (§5). The engine imports
`@toyart/input/local` and its own `src/local_coop/` runtime only through one dynamic `import()`
(`packages/engine/src/local_coop/local_coop_lazy.ts`).

### 2.3 Bundle

`ENTRY_GROWTH_CAP_BYTES` is 64 kB with about 0.6 kB left after M15. M20's eager additions are kept
to: the `localPlayers` Resource facade (slot 0 only, pending state), the `playerInput` v2 field and
migration, the `groupCamera`/`groupCameraTarget` Component definitions, the recording v2 types and
parser branch, the haptics `slot` option, the ui Menu Owner routing, `game.localPlayers` with its
pending join state, and the generated protocol v5 codecs. Everything in the "lazy" column of §2.4
stays behind `import()`. The integration measures the growth; if it exceeds the cap it first moves
existing rarely used eager code behind `import()` (candidates: the account Screens' copy, dev-only
automation members, net code used only after a Room join) and records what moved. Only if that is
not enough, it raises the cap once with a doc comment that lists what M20 added and the measured
numbers, as M10–M15 did.

### 2.4 File layout

```text
packages/input/
  local.ts                               lazy entry (§2.1)
  src/local/  local_player_types.ts      seeded: every type of §3.1, §4.5, §7.1
              local_players_resource.ts  eager facade: slot 0 view, driver seam (§3.4)
              local_player_driver.ts     lazy: the LocalPlayerDriver (composition)
              device_assignment.ts       lazy: pad/keyboard/touch ownership, pinning, acceptPad closures
              join_watcher.ts            lazy: join detection on unassigned devices (§4.1)
              device_loss.ts             lazy: loss and restore (§4.3)
              slot_runtime.ts            lazy: one InputRuntime + adapters + preset per slot
              stream_recorder.ts         lazy: per-slot recording streams (§7)
              stream_replayer.ts         lazy: per-slot replay, joins at joinTick (§7)
  src/recording/input_recording.ts       (M02) version 2 + migration from 1 (§7)
  src/haptics.ts, haptics_system.ts      (M02) slot routing (§6)
  src/devices/attach_devices.ts          (M05) consults the assignment's acceptPad for slot 0
packages/render/
  src/components/group_camera.ts         `groupCamera`, `groupCameraTarget` (§8.1)
  src/camera/group_framing.ts            frameGroup, frame bounds, anchor subset (pure, §8.2)
  src/camera/group_framing_constants.ts  GROUP_CAMERA_DEFAULTS, TUNED numbers
  src/backend/rigs/group_follow.ts       feeds the framing into the threeQuarter/sideScroller rigs (§8.4)
packages/ui/
  src/ui_input.ts                        resolveUiInput → Menu Input (§5)
  src/screens/menu_input.ts              MenuInput: forwards to the Menu Owner's Input
  src/screens/*                          ScreenEntry.player, openOn over every Local Player
  src/local/local_player_colors.ts       LOCAL_PLAYER_COLORS, localPlayerColor, CSS variables
packages/engine/
  src/player_input.ts                    playerInput v2 (`slot`) + migration
  src/glue/player_intent_system.ts       per-slot input (§9.1)
  src/local_coop/ local_players_api.ts   eager: game.localPlayers facade + pending state (§12.2)
                  local_coop_lazy.ts     the one import() (§2.2)
                  local_coop_runtime.ts  lazy: wires the driver, spawns, camera glue, HUD, prompts
                  slot_spawns.ts         lazy: spawn/despawn per slot (§9.2)
                  respawn_near_group.ts  respawnNearGroup (eager signature, lazy body via the runtime) (§9.3)
                  keep_in_frame.ts       lazy: Tick framing, push clamps, catch-up timers (§8.5)
                  device_lost_prompt.ts  lazy: §4.4
                  player_hud.ts          lazy: HUD panels (§10.2)
                  offscreen_arrows.ts    lazy: §10.3
                  player_badges.ts       lazy: §10.4
                  local_coop_room.ts     lazy: guest seats through game.room (§11.5)
                  automation_local.ts    `__toyart.localPlayers` (§12.4)
                  local_console.ts       console commands (§12.5)
  src/replay.ts                          v2 streams (§7.4)
packages/net/src/replication/            owned updates per Local Player (§11.5)
protocol/schema.ts                       protocol v5 (§11.2)
server/src/ToyArtEngine.Server/Rooms/    guest seats (§11.3)
apps/sandbox/content/levels/coop-yard.level.json, apps/sandbox/src/levels/coop_yard*.ts
apps/sandbox/recordings/coop-yard.input.json (+ coop_yard_script.ts)
apps/sandbox/e2e/coop.e2e.ts
docs/local-coop.md                       the guide
```

Files over ~300 lines are split (DEV-06). Every public symbol has a doc comment.

---

## 3. Local Players in `@toyart/input` (INP-17)

### 3.1 Types (`src/local/local_player_types.ts`, seeded)

```ts
/** A Local Player's slot: 0 is the primary Player (the `input` Resource). */
export type LocalPlayerSlot = 0 | 1 | 2 | 3;

/** Most Local Players on one device. */
export const LOCAL_PLAYER_MAX = 4;

/** The devices a Local Player reads. */
export type LocalPlayerDevice =
  /** Slot 0 while it is the only Player: every device, exactly as M01–M15. */
  | { readonly kind: "any" }
  /** One gamepad, by its index in `navigator.getGamepads()`. */
  | { readonly kind: "gamepad"; readonly pad: number }
  /** The keyboard (and the mouse when `preset` is undefined); `preset` names a keyboard-half Binding Preset. */
  | { readonly kind: "keyboard"; readonly preset?: string }
  /** Touch controls (slot 0 only). */
  | { readonly kind: "touch" }
  /** Replay or injection only: no device adapter (recordings, tests, agents). */
  | { readonly kind: "none" };

/** Whether a Local Player's devices are present. */
export type LocalPlayerState = "active" | "deviceLost";

/** One joined Local Player (read-only view; replaced, not mutated, when it changes). */
export interface LocalPlayer {
  readonly slot: LocalPlayerSlot;
  /** This Player's Input: Actions, Axes, contexts, Bindings, Active Device, modifiers. Slot 0's is `world.resource("input")`. */
  readonly input: GameInput;
  readonly device: LocalPlayerDevice;
  readonly state: LocalPlayerState;
  /** The Tick of this Player's first latch (0 for slot 0). */
  readonly joinTick: number;
}

/** The `localPlayers` Resource. */
export interface LocalPlayers {
  /** Most Players allowed at once (1–4; `createGame({ localPlayers: { max } })`). */
  readonly max: number;
  /** Joined Players in slot order. Always contains slot 0. */
  readonly players: readonly LocalPlayer[];
  readonly count: number;
  /** The joined Player in `slot`, or null. */
  player(slot: number): LocalPlayer | null;
  /** The Input of `slot`, or null when that slot has not joined. Tick code may call it. */
  input(slot: number): GameInput | null;
  /** Drop-in join is open (default true when max > 1). Frame phases only (TAE3019 inside a Tick). */
  joining: boolean;
  /** Join a Player now (menus, tests, agents). Lowest free slot unless `slot` is given. Fails with TAE3020 when full, the slot is taken or the device is owned. */
  join(device: LocalPlayerDevice, slot?: LocalPlayerSlot): LocalPlayer;
  /** Leave (pause menu). Slot 0 cannot leave (TAE3020). Frame phases only. */
  leave(slot: LocalPlayerSlot): void;
  /** Increments on every join, leave, device change and state change. */
  readonly version: number;
}
```

`ResourceTypes.localPlayers: LocalPlayers` is declared by `@toyart/input`.

### 3.2 Per-slot Inputs

- Slot `k ≥ 1` gets a new `InputRuntime` built from the **same resolved options** as slot 0
  (Actions, Axes, contexts, Bindings, presets, deadzone), with its own Binding overrides (session
  only in M20, §16) and its own recorder.
- A keyboard-half device applies its preset (`bindings.applyPreset(preset)`) to that slot's
  Input; joining a right-hand Player with `keyboardSplit` applies `keyboardLeftHand` to slot 0
  and `keyboardRightHand` to the new slot. When the right-hand Player leaves, slot 0's preset
  returns to what it was before.
- The `input.poll` and `input.latch` Systems poll and latch every joined slot, in slot order,
  after slot 0. Reads from Tick code see each slot's latched view, as for slot 0.
- Every slot's Input has its own Binding Context stack, Active Device and Tick Device. Glyphs
  for a Player use that Player's Active Device.

### 3.3 Device assignment

- **One Player:** slot 0 has `{ kind: "any" }`; adapters attach exactly as in M05 (all pads
  merged, keyboard, mouse, touch).
- **Pinning:** when the second Player joins, slot 0 is pinned from its Active Device:
  `gamepad` → `{ kind: "gamepad", pad: <last used pad index> }`; `keyboardMouse` or `none` →
  `{ kind: "keyboard" }`; `touch` → `{ kind: "touch" }`. When the Player count drops back to 1,
  slot 0 returns to `any`.
- **Exclusive pads:** each slot's gamepad adapter is attached with `acceptPad: (i) => owner(i) ===
  slot`, where `owner` is the assignment table. Slot 0 while `any` accepts every pad no other slot
  owns.
- **Keyboard and mouse:** the keyboard adapter feeds every slot whose device is `keyboard`;
  presets keep the halves apart. The mouse feeds only a slot with `{ kind: "keyboard" }` and no
  preset. Touch feeds only slot 0.
- A pad index owned by a slot stays owned while the slot is `deviceLost` (§4.3) until the slot
  is restored with another pad or leaves.

### 3.4 Driver seam (bundle)

The eager `localPlayers` Resource knows slot 0 only and holds a nullable driver:

```ts
/** Implemented by the lazy driver; the eager Resource forwards to it once installed. */
export interface LocalPlayerDriver {
  readonly players: readonly LocalPlayer[];
  pollFrame(): void; // called by input.poll after slot 0's pollFrame
  latchTick(): void; // called by input.latch after slot 0's latchTick
  join(device: LocalPlayerDevice, slot?: LocalPlayerSlot): LocalPlayer;
  leave(slot: LocalPlayerSlot): void;
  dispose(): void;
}

/** `@toyart/input/local`: installs the driver into the World's `localPlayers` Resource. */
export function installLocalPlayerDriver(
  world: World,
  options: LocalPlayerDriverOptions,
): LocalPlayerDriver;

export interface LocalPlayerDriverOptions {
  readonly max: number; // 2–4
  readonly joining: boolean;
  readonly keyboardSplit: boolean;
  /** Device sources; omitted members attach nothing (headless). */
  readonly devices: Partial<
    Pick<DeviceTargets, "keyboard" | "pointer" | "getGamepads" | "keyboardScope">
  >;
}
```

Without a driver (`max` 1), `join` fails with TAE3020 ("local co-op is off: set
`localPlayers.max`"), `players` is `[slot 0]` and `input(0)` is the `input` Resource.

---

## 4. Join, leave and device loss (INP-18)

### 4.1 Join triggers (`join_watcher.ts`)

Checked in `input.poll` while `joining`, `count < max` and no slot is `deviceLost`:

1. A **gamepad** with a standard mapping, connected and unassigned, with a rising edge on a face
   button (0–3) or Start (9) → join `{ kind: "gamepad", pad }`. While slot 0 is `any`, the pad it
   used last counts as slot 0's (when its Active Device is `gamepad`); every other pad is
   unassigned.
2. The **keyboard** when no slot has a `keyboard` device: a rising edge on a key bound to
   `menuConfirm` → join `{ kind: "keyboard" }`.
3. With `keyboardSplit`, while exactly one slot holds `{ kind: "keyboard" }` without a preset: a
   rising edge on `Enter` → slot 0 (or that slot) gets `keyboardLeftHand`, the new Player gets
   `{ kind: "keyboard", preset: "keyboardRightHand" }`.

The new Player takes the lowest free slot. Its Input is created, attached and polled in the same
`input.poll`, the control that joined is suppressed in that Input until released (it never
produces a `pressed` edge there), the `localPlayerJoined` event is emitted, and the Player's
`joinTick` is the Tick of the next `input.latch`. Exit criterion 2: the Player is in
`localPlayers.players` at the end of the Frame in which the button went down.

### 4.2 Leave

`localPlayers.leave(slot)` (Frame phases): releases every Action of that slot's Input, detaches
its adapters, frees its devices, restores slot 0's preset if a keyboard half is freed, re-pins or
unpins slot 0 (§3.3), emits `localPlayerLeft` and disposes the runtime at the next `input.latch`.
Slots are not compacted: Player 3 stays Player 3 when Player 2 leaves.

### 4.3 Device loss and restore (`device_loss.ts`)

- A slot whose device is `{ kind: "gamepad", pad }` and whose pad is null or not connected in
  `input.poll` becomes `deviceLost` in that Frame: its Input `releaseAll()`s (Frame phase), stays
  neutral (every read false/zero) until restored, and `localPlayerDeviceLost` is emitted.
- While any slot is `deviceLost`, a face-button or Start rising edge on a gamepad no active slot
  owns restores the **lowest** `deviceLost` slot with that pad (the index may differ from the old
  one), the press is suppressed, and `localPlayerDeviceRestored` is emitted.
- Slot 0 while `any`, keyboard and touch devices are never lost. Slot 0 pinned to a pad is.
- Loss and restore are Frame decisions; the Tick view follows at the next latch, so recordings
  store the neutral input of a lost Player as ordinary Action data.

### 4.4 Lost-device policy (engine, lazy)

`localPlayers.deviceLost` option:

- `"pausePlayer"` (default): the Player's Character gets neutral intent (it already does through
  its neutral Input); a prompt appears in that Player's HUD panel: String Table key
  `coop.reconnect` ("Player {n}: reconnect a gamepad and press a button"), with that Player's
  colour, removed on restore.
- `"pauseGame"`: `time.hold("coop.deviceLost")` and a modal Screen `coop.reconnect` with the same
  text and a "Leave" button (`localPlayers.leave(slot)`); released on restore or leave.

### 4.5 Events (registered by the input Plugin, emitted in Frame phases)

```ts
export interface LocalPlayerJoinedEvent {
  readonly slot: LocalPlayerSlot;
  readonly device: LocalPlayerDevice;
}
export interface LocalPlayerLeftEvent {
  readonly slot: LocalPlayerSlot;
}
export interface LocalPlayerDeviceLostEvent {
  readonly slot: LocalPlayerSlot;
}
export interface LocalPlayerDeviceRestoredEvent {
  readonly slot: LocalPlayerSlot;
  readonly device: LocalPlayerDevice;
}
// EventTypes: localPlayerJoined, localPlayerLeft, localPlayerDeviceLost, localPlayerDeviceRestored
```

Tick code that needs to react to joins reads `localPlayers.players` and `joinTick`, never these
Frame events (invariant 5).

---

## 5. Menu Owners and UI routing (INP-18)

- `resolveUiInput(world)` returns a **Menu Input** (`src/screens/menu_input.ts`): an `Input`
  whose Frame reads (`pressed`, `released`, `held`, `value`, `axis`, `device`, `deviceVersion`,
  `defaultDevice`, `bindings`, `contexts`) forward to the Input of the current **Menu Owner**.
  With one Player the Menu Owner is always slot 0, so M05 behaviour is unchanged.
- **Menu Owner:** the `player` of the top Screen entry; with no Screen open, slot 0.
- `ui.screens.push(screen, params, { player })` names the owner (default: the Menu Owner of the
  current top, else 0). `ScreenEntry` gains `readonly player: LocalPlayerSlot`.
- **openOn** triggers check every joined Local Player's Input in slot order; the first Player
  with a `pressed` edge on the trigger's Action opens the Screen and becomes its owner. Pointer
  lock, fullscreen and blur triggers open it for slot 0.
- **Contexts:** opening a Screen pushes its context (default `menu`) on the owner's Input, and,
  when that context's `below` is `"block"`, pushes `blocked` on every other joined Input; closing
  releases all of them. Players who join while a blocking Screen is open get `blocked` pushed too.
- Glyphs inside a Screen use the owner's Active Device; HUD Glyphs bound with
  `bindGlyph(..., { player })` use that Player's (default slot 0).
- The demo's and template's pause menu gain a **Leave** button shown for a Menu Owner other than
  slot 0 (`localPlayers.leave(owner)`).

---

## 6. Haptics per Player (UI-18)

```ts
export interface HapticPlayOptions {
  /** Rumble this Local Player's gamepad; nothing happens when that Player has no gamepad. */
  readonly slot?: LocalPlayerSlot;
}
// Haptics.play(effect: HapticPreset | HapticPattern, options?: HapticPlayOptions): void
```

Without `slot` the M02 behaviour holds (the last used pad). The queue keeps the strongest request
per **pad** per Frame (previously per Frame). `lastPlay` gains `slot: LocalPlayerSlot | null`.

---

## 7. Input Recordings v2 (QA-20)

### 7.1 Format

```ts
export interface InputRecording {
  readonly format: "toyart-input-recording";
  readonly version: 2;
  readonly tickRate: number;
  readonly ticks: number;
  readonly meta: InputRecordingMeta;
  /** Slot 0's stream (unchanged from v1). */
  readonly actions: RecordedActions;
  readonly axes: RecordedAxes;
  readonly devices: RecordedDevices;
  /** One stream per extra Local Player, in join order. Omitted when there are none. */
  readonly localPlayers?: readonly InputRecordingStream[];
  readonly expect?: InputRecordingExpect;
}

export interface InputRecordingStream {
  readonly slot: 1 | 2 | 3;
  /** The Tick of this Player's first latch. */
  readonly joinTick: number;
  /** The Tick after its last latch; omitted when it stayed to the end. */
  readonly leaveTick?: number;
  readonly actions: RecordedActions;
  readonly axes: RecordedAxes;
  readonly devices: RecordedDevices;
}
```

`expect.entities?: { entity: string; position: [x, y, z] }[]` is appended for the extra Player
Characters (by `slot:<n>` in place of a Stable ID).

### 7.2 Migration

`parseInputRecording` accepts version 1 and returns version 2 (the v1 fields as they are, no
`localPlayers`). Version 3 or above, a duplicate slot, `joinTick ≥ leaveTick`, `joinTick`
outside `[0, ticks)` or overlapping streams for the same slot fail with TAE3006. A fixture
`packages/input/src/recording/fixtures/recording_v1.input.json` and its v2 result are tested. The
shipped sandbox recordings are rewritten as v2 by `deno task recordings` (no content change).

### 7.3 Recording

`game.input.startRecording()` on slot 0 also starts a stream for every slot that joins while it
runs (through the driver). `stopRecording()` returns one v2 document.

### 7.4 Replay

`game.input.replay(recording)` and `replayRecording(...)`: a recording with `localPlayers` needs
the driver; `replayRecording` installs it with `max = max(slot) + 1` and `joining: false`. At the
latch of each stream's `joinTick` the replayer joins that slot with `{ kind: "none" }` (emitting
the join as live joins do, so spawns run, §9.2), drives it from the stream, and leaves it at
`leaveTick`. A recording whose streams cannot be satisfied (slot taken by a live Player) fails
with TAE3007.

---

## 8. The Group Camera (REN-32)

### 8.1 Components (`packages/render/src/components/group_camera.ts`)

```ts
export const GroupCamera = defineComponent("groupCamera", {
  doc:
    "Frames every Local Player (and groupCameraTarget Entities) with this camera: pull back up to maxDistance, then keep in frame.",
  fields: {
    /** Closest camera distance in metres (one Player stays at the rig's distance × zoom when larger). */
    minDistance: field.number({ default: 0, min: 0, unit: "m" }),
    /** The zoom-out limit in metres; 0 = the rig's distance × 1.8 (GROUP_CAMERA_DEFAULTS.maxDistanceScale). */
    maxDistance: field.number({ default: 0, min: 0, unit: "m" }),
    /** Screen-space margin kept around every target, as a fraction of the half view (0–0.45). */
    margin: field.number({ default: 0.18, min: 0, max: 0.45 }),
    /** What happens at the limit. */
    keepInFrame: field.enum(["push", "catchUp"], { default: "push" }),
    /** Seconds a Player may stay outside the frame before catchUp respawns them. */
    catchUpSeconds: field.number({ default: 1, min: 0, max: 10, unit: "s" }),
    /** Direction of progress for choosing who stays framed at the limit; zero = none (lowest slot wins). */
    progress: field.vec3({ default: [0, 0, 0] }),
  },
});

export const GroupCameraTarget = defineComponent("groupCameraTarget", {
  doc: "A companion the Group Camera keeps in frame besides the Player Characters.",
  fields: { weight: field.number({ default: 1, min: 0, max: 4 }) },
});
```

- Both are authored, persisted Components at version 1, registered by the render Plugin.
- The Group Camera applies when the **used** camera (M01 `selectUsedCamera`) has `groupCamera`
  and its resolved rig is `threeQuarter` or `sideScroller`; with `follow`, `orbit` or `free` it is
  ignored with one TAE2016 warning per camera.
- Targets: every Entity with `playerInput` and a `transform` whose slot is joined and not
  `deviceLost` (weight 1), plus every Entity with `groupCameraTarget` (its weight). Remote Copies
  have no `playerInput` (`remoteStrip`), so only Local Players are framed. With no target,
  `camera.follow` is used as before.
- `camera.follow` is ignored while the Group Camera applies; `zoom`, `yawDeg`, `pitchDeg`,
  `trauma`, `zoomPunch`, `bounds` and collision keep working.

### 8.2 Framing (`src/camera/group_framing.ts`, pure, three-free)

```ts
export interface GroupFramingTarget {
  readonly position: Readonly<Vec3>;
  readonly weight: number;
  readonly slot: number;
}

export interface GroupFramingView {
  readonly yawDeg: number;
  readonly pitchDeg: number;
  readonly verticalFovDeg: number;
  readonly aspect: number; // width / height
  /** The rig's distance × camera.zoom (the one-Player distance). */
  readonly baseDistance: number;
}

export interface GroupFramingSettings {
  readonly minDistance: number;
  readonly maxDistance: number; // resolved (never 0)
  readonly margin: number;
  readonly progress: Readonly<Vec3>;
}

export interface GroupFraming {
  /** The point the rig aims at (weighted centre of the framed subset). */
  readonly centre: Vec3;
  /** Camera distance, in [max(minDistance, baseDistance), maxDistance]. */
  distance: number;
  /** True when the targets need more than maxDistance. */
  atLimit: boolean;
  /** Per target index: inside the frame (with margin) at this framing. */
  readonly inFrame: boolean[];
}

/** Computes the framing into `out` (no allocation once `out` is sized). */
export function frameGroup(
  targets: readonly GroupFramingTarget[],
  view: GroupFramingView,
  settings: GroupFramingSettings,
  out: GroupFraming,
): GroupFraming;

/** The world-space half extents (right, up axes) of the frame at `distance` (margin applied). */
export function frameHalfExtents(
  view: GroupFramingView,
  distance: number,
  margin: number,
  out: Vec2,
): Vec2;
```

Rules (each tested in `group_framing_test.ts`):

1. Targets are expressed in the camera's right/up/forward basis from yaw and pitch. The centre
   is the weighted mean; the required distance is the smallest `d` for which every target's
   offset from the centre along right and up fits within `frameHalfExtents(view, d, margin)`
   (depth along forward accounted for by projecting at `d + depth`).
2. `distance = clamp(max(required, baseDistance, minDistance), …, maxDistance)`. One target
   gives `baseDistance` exactly, so a single Player sees the M01 framing.
3. `atLimit` when `required > maxDistance`. Then the **anchor subset** is framed: the largest
   subset of targets that fits at `maxDistance`; ties go to the subset whose weighted centre lies
   farthest along `progress` (when non-zero), then to the subset containing the lowest slot;
   `centre` is that subset's weighted centre, and `inFrame` marks who is outside.
4. Continuous in the targets' positions while not at the limit (no jumps as Players move).

### 8.3 Constants (`group_framing_constants.ts`, TUNED)

`GROUP_CAMERA_DEFAULTS = { maxDistanceScale: 1.8, pullOutLambda: 4, pushInLambda: 1.5,
centreLambda: 6, pushEdgeSlack: 0.05 }`.

### 8.4 Render (`src/backend/rigs/group_follow.ts`)

Per Frame in `render.camera`: the rig takes the latest **Tick framing** published by the engine
glue (§8.5) through the `groupFraming` Resource (`{ tick, centre, distance, atLimit }`), and
smooths toward it: centre with `damp(…, centreLambda)`, distance with `pullOutLambda` when growing
and `pushInLambda` when shrinking. The followed point of the threeQuarter rig and the target of
the side-scroller framing become the smoothed centre; the rig's distance becomes the smoothed
distance. Without a published framing (headless, the first Frame) the rig computes `frameGroup`
from drawn positions itself.

### 8.5 Tick framing and keep-in-frame (engine, lazy, `keep_in_frame.ts`)

System `engine.groupFraming` (phase `postTick`, after `physicsWriteback`): computes `frameGroup`
from the Players' simulated positions and the used camera's yaw, pitch, FOV and aspect (aspect
from the last rendered size; headless 16/9) and writes the `groupFraming` Resource. Then:

- **`push`** (System `engine.groupPush`, phase `tick`, after `engine.playerIntent`, before the
  controllers): for each Player Character whose position lies within `pushEdgeSlack` of the
  limit frame's edge or beyond, the component of `characterIntent.move` (in world XZ, after the
  camera-yaw rotation) that points outward is removed. Players are never teleported by `push`;
  one that is still outside (pushed by physics) after `catchUpSeconds` is respawned (§9.3).
- **`catchUp`**: a Player outside the frame (`inFrame` false) for `catchUpSeconds` of Ticks is
  respawned beside the anchor subset (§9.3); the timer resets when back in frame.

Both rules run only while two or more targets exist and `atLimit` is reached; they are pure
functions of simulated state (invariant 5).

---

## 9. Player Characters per slot, spawns and respawn (GPK-15)

### 9.1 `playerInput` v2 and intent

```ts
export const PlayerInput = defineComponent("playerInput", {
  doc: "Marks a Player Character driven by Local Player `slot`.",
  version: 2,
  migrations: [{ from: 1, migrate: (data) => ({ ...data, slot: 0 }) }],
  fields: { slot: field.integer({ default: 0, min: 0, max: 3 }) },
});
```

- `engine.playerIntent` reads `localPlayers.input(entity.playerInput.slot)`; a null Input (slot
  not joined) or a `deviceLost` Player writes neutral intent (move zero, jump false, no new
  press ticks). The camera yaw is the used camera's, as before.
- `engine.cameraControl` reads look and zoom from slot 0 only. While a Group Camera applies, it
  ignores look input (the framing keeps the camera's authored yaw and pitch); zoom still works.
- Code that meant "the Player" (`playerInput` queries picking the lowest id) keeps working with
  slot 0; new helpers `localPlayerCharacter(world, slot): EntityId | null` and
  `localPlayerCharacters(world): readonly EntityId[]` (engine) replace ad-hoc queries in engine
  glue (camera zones count every slot's Character).
- Level and Prefab documents get `componentVersions.playerInput: 2` through `deno task
  assets:import --migrate`; fixture `packages/engine/src/fixtures/player_input_v1.prefab.json`.

### 9.2 Spawns (`slot_spawns.ts`)

- Prefab: `localPlayers.prefab` option, else the Project's `multiplayer.playerPrefab`, else the
  Prefab of slot 0's Character (its `$prefab` Stable reference, when the Level recorded one);
  without one, the first join fails with TAE9029.
- On a join (applied at the Tick of `joinTick`, System `engine.localPlayerSpawns`, phase
  `preTick` after `input.latch`): the Prefab is instantiated with `playerInput.slot = k`,
  `atSpawnPoint` removed, and placed by §9.3's placement rule beside the group (or at the Level's
  default Spawn Point when no Character exists yet).
- On a leave: the slot's Character is despawned at the next Tick (`engine.localPlayerSpawns`).
- A Character for slot `k` authored in the Level (`playerInput.slot: k`) is used instead of
  spawning one; it is inert (neutral intent) while slot `k` is not joined.

### 9.3 Respawn near the group (`respawn_near_group.ts`)

```ts
/** Teleports a Player Character beside the group (beside the anchor subset when at the limit). Returns false when no other Character exists. */
export function respawnNearGroup(world: World, entity: EntityId): boolean;
```

Placement: the nearest other framed, active Player Character to the framing centre is the
anchor; candidates are the anchor's position plus `SPAWN_OFFSETS` (TUNED: `[±1.2, 0, 0]`,
`[0, 0, ±1.2]`, rotated by camera yaw), each checked with a downward ray of 4 m from 2 m above
through the engine's physics seam; the first hit wins, else the anchor's position plus 0.5 m up.
The teleport uses `teleport(world, entity, point)` (velocity reset). Games call it from their own
fall rules (the demo's `fallRespawn` does when more than one Player is joined).

---

## 10. Player colours, HUD panels, off-screen arrows (UI-18)

### 10.1 Colours (`packages/ui/src/local/local_player_colors.ts`)

```ts
/** One colour per slot, distinguishable with the common colour-vision deficiencies and ≥ 3:1 against the HUD panel fill; always shown with the Player number. */
export const LOCAL_PLAYER_COLORS: readonly [string, string, string, string];
export function localPlayerColor(slot: number): string;
```

The ui runtime sets `--toy-player-1` … `--toy-player-4` on the Overlay root; Games override them
in CSS. A test checks pairwise distance in OKLab under protanopia, deuteranopia and tritanopia
simulation (≥ 0.08) and contrast against `--toy-color-panel` (≥ 3:1) for both shipped Style
Presets.

### 10.2 HUD panels (`player_hud.ts`, lazy; API on `game.localPlayers`)

`game.localPlayers.hud(slot): HTMLElement` returns that Player's panel (`.toy-player-hud`,
`data-player="<n>"`), mounted in `top-left`, `top-right`, `bottom-left`, `bottom-right` for slots
0–3 when the slot joins and removed when it leaves; it carries a number badge in the Player
colour, the device-lost prompt (§4.4) and whatever the Game appends. While one Player is joined
no panel is mounted (`hud(0)` returns a detached element that mounts when a second Player joins),
so single-Player HUDs are unchanged.

### 10.3 Off-screen arrows (`offscreen_arrows.ts`)

Per Frame, for each joined Player whose Character projects outside the viewport (through the
`UiProjector` seam): an arrow (`.toy-offscreen-arrow`) at the viewport edge, `--toy-player-n`
fill and the number, pointing at the Character, inset by the safe area; hidden while in view. On
by default when two or more Players are joined (`localPlayers.arrows: false` turns it off).

### 10.4 Badges (`player_badges.ts`)

A small "P<n>" chip in the Player colour anchored 0.4 m above each Local Player Character
(`ui.anchor`) while two or more Players are joined (`localPlayers.badges: false` turns it off).

---

## 11. Several Players per connection (NET-31)

### 11.1 Model

A connection's **primary Player** is the one from `Welcome`. Local Players 1–3 join the primary
Player's Room as **guest seats**: server-side Players with their own `playerId` and Player
Character record, `AccountId` = the primary Account, display name `"<primary> (P<n+1>)"`, no
resume token of their own (they live and resume with the connection).

### 11.2 Protocol v5 (`protocol/schema.ts`)

`protocolVersion = 5`. Appended:

```ts
message(40, "AddLocalPlayer", "Seat a Local Player of this connection in its Room.", "toServer", {
  requestId: t.uint32({ min: 1 }),
  slot: t.int32({ min: 1, max: 3 }),
  components: t.array(t.string(64), 64), // as JoinRoom: the Component names this Character replicates
}),
message(41, "LocalPlayerAdded", "A guest seat was granted.", "toClient", {
  requestId: t.uint32({ min: 1 }),
  slot: t.int32({ min: 1, max: 3 }),
  playerId: t.int32({ min: 1 }),
  playerNetId: t.uint32({ min: 1 }),
  spawn: t.optional(NetTransform),
}),
message(42, "LocalPlayerRefused", "A guest seat was refused.", "toClient", {
  requestId: t.uint32({ min: 1 }),
  slot: t.int32({ min: 1, max: 3 }),
  reason: RoomRefusalReason, // gains appended value `notInRoom`
}),
message(43, "RemoveLocalPlayer", "A Local Player left.", "toServer", {
  slot: t.int32({ min: 1, max: 3 }),
}),
```

- `RequestOwnership`, `ReleaseOwnership`, `GameAction` and `EntityMessage` gain an appended
  `playerId: t.int32({ min: 0 })` (0 = the primary Player). A `playerId` that is not a Player of
  the connection makes the message malformed (M09 §9.8 step 1, now for every message carrying
  one), exactly as `OwnedUpdate.playerId` already is.
- `Welcome` gains appended `localPlayers: t.array(LocalPlayerSeat, 3)` with `LocalPlayerSeat {
  slot, playerId, playerNetId }`: on a resumed connection the guest seats are kept and listed.
- `NetTransform` and `RoomRefusalReason` are the existing identifiers in `schema.ts`; the codegen
  and `protocol.lock.json` are regenerated (`protocolVersion` 5).

### 11.3 Server (`server/src/ToyArtEngine.Server/`)

- `Player` gains `int Seat` (0 primary, 1–3 guest) and `Player? Primary` (null for a primary);
  `PlayerRegistry.CreateGuest(Player primary, int seat)`.
- `Room.Seats` is keyed by a **seat key**: `accountId` for a primary, `accountId#<seat>` for a
  guest. `HasSeatFor` counts Players: `Seats.Count < MaxPlayers` (plus the existing re-join
  cases). `AddLocalPlayer` when the connection's primary is in no Room → `LocalPlayerRefused
  { notInRoom }`; Room full → `{ full }` (TAE8964 logged at info); a slot already seated for this
  connection, or a 5th Player → malformed (TAE8965, connection closed as for other malformed
  messages).
- Single-player mode: the Room's limit is 4 Players, all from the one connection (`MaxPlayers =
  Settings.SinglePlayer ? 4 : …`), and a second connection is still refused as before.
- A guest seat's Player Character is spawned and replicated like any Player's (Interest
  Management centred on it too). `LeaveRoom`, a Level change, an expired disconnect or a primary
  leaving the Room remove every guest seat of that connection; `RemoveLocalPlayer` removes one.
  Each removal despawns its Player Character and releases what it owned as M10 does for a
  leaving Player.
- Ownership, held Entities, delegation candidates and Entity message routing are by Player id
  and need no change beyond accepting a connection's guest `playerId`s.
- **Saves:** a guest seat has no Player Save: `LoadSave` is skipped, its inventory is
  session-only, `SaveNow` for it succeeds without writing; edits it makes go into the Game
  World's Edit Layer as usual (ADR 0102).
- Rule Handlers see guest seats as Players (`IPlayer.IsGuestSeat` appended, `IPlayer.Primary`).

### 11.4 Tests (C#)

`server/tests/ToyArtEngine.Server.Tests/Realtime/LocalPlayerSeatTests.cs`: two Players on one
connection fill a 2-Player Room (a second connection is refused `full`); a Room with
`MaxPlayersPerRoom = 3` and one other connection seats one guest and refuses the next with
`LocalPlayerRefused { full }`; resume keeps guest seats; ownership requests with a guest
`playerId` succeed and with a foreign `playerId` close the connection; leaving removes guests; a
guest's `SaveNow` writes nothing.

### 11.5 Client (`packages/net`, `packages/engine/src/local_coop/local_coop_room.ts`)

- When a Local Player joins while the client is in a Room (or a Room is joined while Local
  Players exist), the client sends `AddLocalPlayer` with that slot's Character components; on
  `LocalPlayerAdded` that Character gets `netEntity { netId: playerNetId, owner: playerId }` and
  is replicated as owned (the server's `spawn`, when present, places it as `RoomJoined.spawn` does
  for the primary). On `LocalPlayerRefused` the Local Player leaves again and a toast
  `coop.roomFull` (or `coop.notInRoom`) is shown (TAE8007 logged at info).
- Owned replication keeps one owned state per Local Player and sends one `OwnedUpdate` per
  Player per send interval, each with its `playerId`. Prediction and Corrections apply per
  Character.
- `game.room.localPlayers: ReadonlyMap<LocalPlayerSlot, number>` (slot → playerId, slot 0 =
  `game.room.playerId`). Game Actions and Entity messages take an optional `{ player: slot }`
  option that fills `playerId`; ownership requests made for an Entity driven by slot `k` use slot
  `k`'s `playerId`.
- Resume: the guest seats from `Welcome.localPlayers` re-bind to their slots; seats whose slot is
  no longer joined locally are removed with `RemoveLocalPlayer`.

---

## 12. Engine wiring: options, `game.localPlayers`, Systems, automation, console

### 12.1 Options

```ts
export interface LocalPlayersOptions {
  /** Most Local Players (1–4). Default 1: local co-op off, nothing loads. */
  readonly max?: number;
  /** Drop-in join open from the start. Default true when max > 1. */
  readonly joining?: boolean;
  /** Allow two Players on one keyboard (left and right halves). Default true. */
  readonly keyboardSplit?: boolean;
  /** Default "pausePlayer" (§4.4). */
  readonly deviceLost?: "pausePlayer" | "pauseGame";
  /** The Player Character Prefab for joined slots (§9.2). */
  readonly prefab?: string;
  /** Off-screen arrows (§10.3) and Player badges (§10.4). Default true. */
  readonly arrows?: boolean;
  readonly badges?: boolean;
}
// GameOptions.localPlayers?: LocalPlayersOptions; ProjectDefinition.localPlayers?: LocalPlayersOptions
// (createGame options win per field). Headless test seam:
// HeadlessGameOptions.devices?: { readonly getGamepads?: () => readonly (GamepadLike | null)[] }
```

`max` outside 1–4 fails with TAE9030. With `max > 1`, `start()` awaits the lazy co-op runtime
before the first Frame. Headless Games attach only the gamepad adapters of `devices.getGamepads`
(no keyboard, mouse or touch).

### 12.2 `game.localPlayers` (`LocalPlayersApi`)

```ts
export interface LocalPlayersApi extends LocalPlayers {
  /** The HUD panel of a slot (§10.2). */
  hud(slot: LocalPlayerSlot): HTMLElement;
  /** The Player Character of a slot, or null. */
  character(slot: LocalPlayerSlot): EntityId | null;
  /** Calls `listener` after every join, leave or state change; returns the removal. */
  onChange(listener: (players: readonly LocalPlayer[]) => void): () => void;
}
```

### 12.3 Systems and Resources

| System / Resource          | Phase / kind                     | Note                                |
| -------------------------- | -------------------------------- | ----------------------------------- |
| `localPlayers`             | Resource (input Plugin)          | §3                                  |
| `groupFraming`             | Resource (render Plugin)         | latest Tick framing (§8.4)          |
| `engine.localPlayerSpawns` | preTick, after input.latch       | §9.2 (lazy body)                    |
| `engine.groupPush`         | tick, after playerIntent         | §8.5                                |
| `engine.groupFraming`      | postTick, after physicsWriteback | §8.5, then catch-up                 |
| `engine.localCoopUi`       | frame (`preRender`)              | HUD panels, arrows, badges, prompts |

### 12.4 Automation (`window.__toyart.localPlayers`, dev and e2e builds)

```ts
export interface LocalPlayersAutomation {
  readonly max: number;
  players(): readonly {
    slot: number;
    device: string;
    state: string;
    joinTick: number;
    character: string | null;
  }[];
  join(device: "keyboard" | "keyboardRight" | "none" | { gamepad: number }, slot?: number): number;
  leave(slot: number): void;
  /** Injects into a slot's Input like `__toyart.input` does for slot 0. */
  press(slot: number, action: string, ticks?: number): void;
  setAxis(slot: number, axis: string, x: number, y?: number, ticks?: number): void;
  framing(): { centre: [number, number, number]; distance: number; atLimit: boolean } | null;
}
```

### 12.5 Console

`coop.join [keyboard|keyboardRight|pad <n>]`, `coop.leave <slot>`, `coop.list` (dev builds).

---

## 13. Sandbox co-op yard, demo slice, template

### 13.1 Sandbox (`apps/sandbox/content/levels/coop-yard.level.json`)

A three-quarter yard (`?level=coopYard`, Digit key not reassigned) with a `groupCamera` (push),
two authored Spawn Points, ramps and a long fence so Players can spread past the limit, and a
small panel (`coop_yard_panel.ts`): join/leave buttons, the framing numbers and a keep-in-frame
toggle (push/catchUp). The sandbox project sets `localPlayers: { max: 4 }`.
`apps/sandbox/recordings/coop-yard.input.json`: Player 2 joins at Tick 60 on `none`, both walk
apart until the limit and back; `expect` holds both end positions.

### 13.2 e2e (`apps/sandbox/e2e/coop.e2e.ts`, Vite only, own CI shard `coop`)

Stubs `navigator.getGamepads` with two fake standard pads: pad 1's South joins Player 2 within one
Frame (HUD panel, badge, arrow when off-screen); pad 0 moves only Character 1; disconnecting pad 1
shows the reconnect prompt and Character 2 stops; reconnecting and pressing South restores it; the
camera distance grows as they separate and stops at the limit; no console errors.

### 13.3 Demo

The demo sets `localPlayers: { max: 2 }`. Tabletop: `groupCamera { keepInFrame: "push" }`;
Shelf 1: `groupCamera { keepInFrame: "catchUp", progress: [1, 0, 0] }`. Each Player has a parts
counter in their own HUD panel (who collected which gear, shared progress unchanged); the demo's
`fallRespawn` calls `respawnNearGroup` when two Players are joined; landing rumble goes to that
Player's pad (`{ slot }`); the pause menu has Leave for Player 2.

### 13.4 Template

The template project gets `localPlayers: { max: 2 }` commented out with a pointer to
`docs/local-coop.md`, and its pause Screen gets the Leave button (inert with one Player).

---

## 14. Errors

| Code    | Package | Name                           | When                                                                                    |
| ------- | ------- | ------------------------------ | --------------------------------------------------------------------------------------- |
| TAE3019 | input   | Local Player change in a Tick  | `joining =`, `join`, `leave` inside preTick/tick/postTick                               |
| TAE3020 | input   | Local Player join refused      | co-op off, full, slot taken, device owned, slot 0 leaving, `touch` for slot ≥ 1         |
| TAE2016 | render  | Group Camera rig unsupported   | `groupCamera` on a camera whose rig is follow, orbit or free (warning, once per camera) |
| TAE9029 | engine  | No Player Character Prefab     | a slot joins and §9.2 finds no Prefab                                                   |
| TAE9030 | engine  | Invalid local co-op option     | `localPlayers` option out of range or of the wrong type                                 |
| TAE8007 | net     | Local Player seat refused      | `LocalPlayerRefused` received (info)                                                    |
| TAE8964 | server  | Room full for a Local Player   | `AddLocalPlayer` refused `full` (info)                                                  |
| TAE8965 | server  | Malformed Local Player request | bad slot, slot already seated, more than 4 Players on one connection                    |

TAE3006 and TAE3007 gain the v2 recording cases (§7). Each code gets its `docs/errors.md` entry
and catalog text.

---

## 15. Tests, exit criteria, streams, ADRs, docs

### 15.1 Exit criteria → tests

| Exit criterion                                                                                | Test                                                                                                                                           |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Two fake gamepads drive two Player Characters independently; pad 1 never reaches Player 2     | `packages/engine/src/local_coop/two_pads_test.ts` (headless, `devices.getGamepads`, two Characters)                                            |
| A button on an unused pad joins within one Frame; unplug pauses with a prompt; replug resumes | `packages/input/src/local/join_watcher_test.ts`, `device_loss_test.ts`; `engine/src/local_coop/device_lost_test.ts`; `coop.e2e.ts`             |
| Camera pulls back smoothly to its limit, then keeps both in frame                             | `packages/render/src/camera/group_framing_test.ts` (table over `fixtures/group_positions.json`); `engine/src/local_coop/keep_in_frame_test.ts` |
| A two-Player Input Recording replays to the same end state headless                           | `apps/sandbox/src/replay_test.ts` (coop-yard case, run twice, State Hash and both end positions)                                               |
| Two Local Players join a Room on one connection; the server counts two                        | `LocalPlayerSeatTests.cs` (§11.4); `packages/engine/src/local_coop/local_coop_room_test.ts`                                                    |

### 15.2 Streams

| Stream | Scope                                                                                                                                                                                 |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A      | `@toyart/input`: §3, §4.1–4.3, §4.5, §6, §7 (types, Resource facade and driver seam, `local.ts`, driver, assignment, join, loss, haptics slot routing, recording v2 + fixture); tests |
| B      | `@toyart/render`: §8.1–8.4 (Components, `frameGroup`, constants, rig integration, `groupFraming` Resource, TAE2016); tests with the positions fixture                                 |
| C      | Protocol v5 and server: §11.2–11.4 (schema, codegen, C# Player/seat/Room/handshake/resume/saves, C# tests); TS net client §11.5 in `packages/net`                                     |
| D      | `@toyart/ui`: §5, §10.1 (Menu Input, Screen owner, openOn over Players, context blocking, `bindGlyph` player, colours and CSS variables); tests                                       |
| E      | After integration: engine §9, §10.2–10.4, §11.5 engine part, §12; sandbox, recordings, e2e + CI shard, demo, template, `docs/local-coop.md` and doc updates, bundle check             |

Order: A ∥ B ∥ C ∥ D on disjoint files (A owns `packages/input/`, B `packages/render/`, C
`protocol/`, `server/`, `packages/net/`, D `packages/ui/`), then integration (codegen, the tree
type-checks, every package's tests green), then E. Each stream works from the seeded types; a
deviation is recorded as an "Implementation note" in the section it changes.

### 15.3 ADRs and terms

| ADR  | Title                                                                                |
| ---- | ------------------------------------------------------------------------------------ |
| 0100 | Local Players each own one Input and exclusive devices                               |
| 0101 | The Group Camera frames Players from Tick state and keeps them in frame at its limit |
| 0102 | Local Players join Rooms as guest seats of one connection; guest seats keep no Save  |

CONTEXT.md terms: **Local Player** (updated: slot, device), **Menu Owner**, **Guest Seat**,
**Device Loss**, **Keep-in-Frame Rule**, **Anchor Subset**, **Player Colour**; **Group Camera**
updated with the limit and the rule.

### 15.4 Doc updates

New guide `docs/local-coop.md` (enabling co-op, devices and joining, keyboard halves, device loss,
menus, the Group Camera and its rules, spawns and respawn, HUD, colours, arrows, rumble,
recordings, online guest seats). Updates: READMEs of input, render, ui, net, engine;
`docs/features.md` status for INP-17, INP-18, REN-32, GPK-15, UI-18, NET-31, QA-20;
`docs/errors.md`; `CONTEXT.md`; `docs/demo-game.md` (M20 row); template README;
`docs/architecture/overview.md` (input's lazy `local` entry). The milestone page, `AGENTS.md`
and the root `README.md` Status are written by the main session.

---

## 16. Deferred

- Persisted per-seat Bindings and settings for Local Players 1–3 (Account settings per seat).
- Guest seats signed in with their own Account (ADR 0056 allows it; M20 seats are guests of the
  primary Account), and Saves for guest seats.
- Player colours on replicated Remote Copies (remote clients see guest seats as ordinary Players).
- Per-Player Style Zones and Music Zones (the Listener stays the camera).
- Touch for more than one Player; split-screen (not planned).

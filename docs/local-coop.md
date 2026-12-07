# Local co-op

Two to four Players on one device and one screen: each **Local Player** has their own devices,
their own Input and their own Player Character, and one **Group Camera** keeps everybody in view.
There is no split-screen. This guide shows how to turn it on and how each part behaves.

Binding contract: [architecture/m20-runtime-api.md](architecture/m20-runtime-api.md). Decisions:
[ADR 0100](adr/0100-local-players-each-own-one-input-and-exclusive-devices.md) (one Input per
Player, exclusive devices), [ADR 0101](adr/0101-group-camera-frames-players-from-tick-state.md)
(the Group Camera) and [ADR 0102](adr/0102-local-players-join-rooms-as-guest-seats.md) (Guest
Seats online). Try it in the sandbox's co-op yard (`?level=coopYard`) or the demo with a second
gamepad.

## Enabling local co-op

Local co-op is off by default (`max` 1): nothing of it loads and nothing changes. Turn it on in the
Project Definition or in `createGame` (the `createGame` value wins per field):

```ts
export const gameProject = defineProject({
  // ...
  localPlayers: {
    max: 2, // 1–4; above 1 the co-op runtime loads before the first Frame
    joining: true, // drop-in join open (default true when max > 1)
    keyboardSplit: true, // two Players on one keyboard (default true)
    deviceLost: "pausePlayer", // or "pauseGame" (default "pausePlayer")
    prefab: "prefab.player", // the Player Character of joined slots (see Spawns)
    arrows: true, // off-screen arrows (default true)
    badges: true, // "P2" badges over Characters (default true)
  },
});
```

A value out of range or of the wrong type fails with TAE9030. With `max` above 1, `game.start()`
awaits one `import()` of the co-op runtime (the Local Player driver from `@toyart/input/local` and
the engine's spawns, camera rules and HUD), so the eager bundle carries only a small facade.

Everything is reachable through `game.localPlayers` (and the `localPlayers` Resource in Systems):
`max`, `count`, `players` (slot order, slot 0 always first), `player(slot)`, `input(slot)`,
`joining`, `join(device, slot?)`, `leave(slot)`, `version`, plus `hud(slot)`, `character(slot)`
and `onChange(listener)`.

## Devices and joining

Each Local Player sits in a slot 0–3 and owns its devices exclusively: one gamepad (by its index
in `navigator.getGamepads()`), the whole keyboard with the mouse, one keyboard half, or touch
(slot 0 only). A press on a device reaches only the Player who owns it.

- **Alone**, Player 1 (slot 0) reads every device exactly as a single-Player Game does
  (`device: { kind: "any" }`).
- **Joining**: while `joining` is true and fewer than `max` Players play, a face button or Start on
  a gamepad nobody owns joins a new Player in the lowest free slot. The new Player exists at the end
  of that Frame, its Input latches from the next Tick (its `joinTick`), and the press that joined
  is swallowed until released, so it does not also jump. Player 1 counts as owning the pad it used
  last, so press a button on Player 1's pad first if it has not used one yet.
- When a second Player joins, Player 1 is **pinned** to the device kind it used last (its pad, the
  keyboard or touch); back to one Player, it reads every device again.
- `localPlayers.join({ kind: "gamepad", pad: 1 })`, `{ kind: "keyboard" }`,
  `{ kind: "keyboard", preset: "keyboardRightHand" }` or `{ kind: "none" }` (tests, replays,
  agents) join from code. A refused join (co-op off, full, slot taken, device owned) fails with
  TAE3020; joining or leaving inside a Tick fails with TAE3019, so call them from Frame code, UI
  callbacks or between steps.
- Frame events: `localPlayerJoined`, `localPlayerLeft`, `localPlayerDeviceLost`,
  `localPlayerDeviceRestored`. Tick code reads `players` and `joinTick` instead.

Open and close joins with `localPlayers.joining` (Frame phases only). The sandbox, for example,
allows four Players but opens joins only while its co-op yard is loaded.

## Keyboard halves

With `keyboardSplit`, two Players can share one keyboard: while exactly one Player holds the whole
keyboard, Enter joins a second Player on the right half (Binding Preset `keyboardRightHand`) and
moves the first to the left half (`keyboardLeftHand`). Leaving gives the whole keyboard back.

## Device Loss

An owned gamepad that disappears marks its Player `deviceLost`: their Input is released and
neutral, so their Character stands still (physics still acts on it). The next button press on a
gamepad nobody owns restores the lowest lost slot, whatever its index; joins wait while a slot is
lost.

- `deviceLost: "pausePlayer"` (default): the Game keeps running and that Player's HUD panel shows
  the prompt `coop.reconnect` ("Player 2: reconnect a gamepad and press a button") until restored.
- `deviceLost: "pauseGame"`: Ticks hold and a modal Screen `coop.reconnect` shows the same text
  with a Leave button. The Screen belongs to the lowest Player who still has a device. When Player
  1's pad is the lost one, the Screen has no Leave button (Player 1 cannot leave): reconnecting is
  the way out.

A lost Player still counts for the Group Camera's Tick framing and for placing others: device loss
is not part of an Input Recording, so the simulation never depends on it.

## Menus and the Menu Owner

The Player whose press opened a Screen is its **Menu Owner**: navigation, confirm, back and Glyphs
read that Player's Input, and every other Local Player's Input is blocked while it is open.
`ui.screens.openOn("pause", screen)` checks every joined Player, so whoever presses Start owns the
pause menu. `ui.screens.owner`, `ScreenHost.player` and `ScreenHandle.player` report the owner.

A pause menu usually offers Leave for a second Player. The demo removes the Menu Owner when it is
not Player 1, else the last Player who joined:

```ts
mount(host) {
  const localPlayers = host.world.resource("localPlayers");
  const owner = host.player;
  const last = localPlayers.players[localPlayers.players.length - 1];
  const leaving = owner !== 0 ? owner : last.slot !== 0 ? last.slot : null;
  // ... a button that calls host.close() and then localPlayers.leave(leaving)
}
```

Slot 0 cannot leave (TAE3020). A leave despawns that Player's Character at the next Tick.

## The Group Camera

Add `groupCamera` to the camera Entity of a Level whose camera uses the `threeQuarter` or
`sideScroller` rig (with `follow`, `orbit` or `free` it is ignored with one TAE2016 warning):

```json
{
  "id": "camera",
  "camera": { "follow": "player", "rig": "threeQuarter" },
  "groupCamera": { "keepInFrame": "push" }
}
```

It frames every Local Player Character (and Entities with `groupCameraTarget`, such as a
companion, with their `weight`): it aims at their weighted centre and pulls back as they spread,
from the rig's own distance up to its limit, `maxDistance` (0 = 1.8 × the rig's distance), with a
screen `margin` around everybody. One Player sees exactly the single-Player framing. `camera.follow`
is ignored while the Group Camera applies; zoom, shake and bounds keep working, and look input does
not turn it.

The framing is computed every Tick from simulated positions (the `groupFraming` Resource:
`{ tick, centre, distance, atLimit }`) and only the drawn camera is smoothed per Frame, so Tick
code may read it and recordings replay it exactly.

### Keep-in-Frame Rules

When the Players do not fit at the limit, the camera frames the **Anchor Subset**: the largest
group that fits, ties going to the group farthest along `progress` (a direction, such as `[1, 0, 0]`
on a level that runs to the right), then to the lowest slot. `keepInFrame` decides what happens to
the others:

- **`push`**: the limit frame holds every Player (it is centred on all of them, not on the Anchor
  Subset). Movement that would carry anyone past its edge is removed from their intent, Player 1's
  included, and it starts just before the edge (allowing for momentum), so Players cannot walk
  away from each other and the group stays in one frame. A Player who still ends up outside
  (pushed by physics) for `catchUpSeconds` is respawned beside the group.
- **`catchUp`**: a Player outside the frame for `catchUpSeconds` (default 1 s) of Ticks is
  respawned beside the Anchor Subset. Good for side-scrollers where the group should keep going.

Both rules only act while two or more Players are framed; catch-up only once the limit is
reached.

## Spawns and respawn

When a Player joins, the engine spawns their Player Character at the Tick of their `joinTick`,
beside the group (ground-checked), with `playerInput.slot` set. The Prefab is the `localPlayers`
`prefab` option, else the Project's `multiplayer.playerPrefab`, else the Prefab Player 1's
Character came from (`$prefab` in the Level). Without one, TAE9029 is logged and the slot has no
Character. A Character authored in the Level with `playerInput: { slot: 1 }` is used instead of
spawning one (it stands still while that slot is not joined). Leaving despawns the spawned
Character.

When Player 1's Character is an instance of the same Prefab in the Level document, the joining
Character also gets Player 1's Level patch (for example `characterController.movement.mode` or a
respawn point), without the Stable ID, `name`, `transform`, `atSpawnPoint`, `playerInput` and
Components that reference other Entities. A Character from another Prefab (a dedicated `prefab`
option) is spawned as that Prefab is.

For your own fall rules, `respawnNearGroup(world, entity)` teleports a Character beside the
nearest other Player (beside the Anchor Subset at the limit) and returns false when no other
Character exists:

```ts
const together = world.resource("localPlayers").count >= 2;
if (together && entity.playerInput !== undefined && respawnNearGroup(world, entity.id)) continue;
teleport(world, entity.id, entity.fallRespawn.point);
```

`localPlayerCharacter(world, slot)` and `localPlayerCharacters(world)` find Characters by slot.

## HUD panels, Player Colours, arrows and badges

- **HUD panels**: `game.localPlayers.hud(slot)` returns that Player's panel (`.toy-player-hud`
  with `data-player="<slot + 1>"`), shown in the corner Overlay Slot of the slot (`top-left`,
  `top-right`, `bottom-left`, `bottom-right`) while two or more Players are joined. It carries the
  Player number (`.toy-player-number`) and the reconnect prompt (`.toy-player-prompt`); append your
  own widgets once, for example a `hudCounter` per Player. Alone, no panel shows, so single-Player
  HUDs are unchanged. Headless Games without a ui document throw a TypeError.
- **Player Colours**: `LOCAL_PLAYER_COLORS` (red, blue, green, violet), `localPlayerColor(slot)`
  and the CSS variables `--toy-player-1` … `--toy-player-4`. They are checked for contrast and the
  common colour-vision deficiencies; always show the number next to the colour.
- **Colour vision (M18):** when the Player picks a Colour Vision Mode (`accessibility.colorVision`,
  [accessibility.md](accessibility.md)), the UI Theme writes that mode's checked set of four
  colours (at least OKLab ΔE 0.15 apart with the mode simulated) as `--toy-player-1..4` on the
  Overlay root; "off" restores `LOCAL_PLAYER_COLORS`. Panels, chips,
  badges and arrows follow because they read the variables. `localPlayerColor(slot)` always returns
  the default set, so colour your own HUD and world markers with `var(--toy-player-N)` to follow
  the setting. There is one settings document per device, so the mode applies to every Local
  Player.
- **Off-screen arrows**: a Player whose Character is outside the viewport gets an arrow at the
  edge (`.toy-offscreen-arrow[data-player]`, positioned through `--toy-arrow-x`, `--toy-arrow-y`
  and `--toy-arrow-angle`). `arrows: false` turns them off.
- **Badges**: a "P2" chip (`.toy-player-badge[data-player]`) over each Character while two or more
  Players are joined. `badges: false` turns them off.

String keys you may override in your String Tables: `coop.playerNumber` ("P{n}"),
`coop.reconnect`, `coop.reconnectTitle`, `coop.leave`, `coop.roomFull`, `coop.notInRoom`.

## Rumble

`haptics.play(effect, { slot })` rumbles that Player's gamepad; without `slot` it rumbles the last
used pad as before. Route feedback to the Player it belongs to:

```ts
world.resource("haptics").play("thud", { slot: player.playerInput.slot });
```

`haptics.lastPlay.slot` reports the slot of the last request (tests).

## Recordings and tests

Input Recording format 2 adds one stream per extra Player: the top-level streams are Player 1,
and `localPlayers[]` holds `{ slot, joinTick, leaveTick?, actions, axes, devices }` with Ticks
counted from `joinTick`. Version 1 files migrate on load. `game.input.startRecording()` records
every Player who joins while it runs; `replayRecording(...)` installs the Local Player driver and
joins each stream's slot with `{ kind: "none" }` at its `joinTick`. It takes a code Level, a Level
document or a Level's Asset ID, plus your `project` (or `assets`), so a co-op recording made in one
of your Level documents replays headless:

```ts
const result = await replayRecording({ recording, level: "level.yard", project });
```

In `expect.entities`,
`"slot:<n>"` names Local Player n's Character; `ReplayResult.entityPositions` lists their end
positions.

Headless tests can join Players with `{ kind: "none" }` and inject input into
`game.localPlayers.input(1)`, or pass fake gamepads with
`createGame({ headless: true, devices: { getGamepads: () => pads } })`. In the browser,
`window.__toyart.localPlayers` (dev and automation builds) offers `players()`, `join`, `leave`,
`press(slot, action)`, `setAxis(slot, axis, x, y)` and `framing()`, and the dev console has
`coop.join [keyboard|keyboardRight|pad <n>]`, `coop.leave <slot>` and `coop.list`. The sandbox's
`apps/sandbox/recordings/coop-yard.input.json` and `apps/sandbox/e2e/coop.e2e.ts` are worked
examples.

## Online: Guest Seats

In a Room, Local Players 2–4 join as **Guest Seats** of the same connection: full Players for
ownership, Interest Management, Room limits and Rule Handlers, counted against
`MaxPlayersPerRoom` and `MaxPlayersPerWorld`, sharing Player 1's Account and connection. A Guest
Seat keeps no Player Save and no persisted inventory; its Edit Layer edits persist with the Game
World as usual. The engine seats joining Players automatically (`game.room.localPlayers` maps slots
to Player ids); a refused seat (`full`, `notInRoom`) logs TAE8007 and the Player keeps playing
locally. Act as a Local Player with `{ player: slot }`:

```ts
await game.actions.call(OpenChest, { chest: "chest-1" }, { player: 1 });
```

Game Actions, Entity messages and ownership requests take the same option; Rule Handlers on the
server see the Guest Seat's own Player id.

## Errors

| Code    | When                                                                                |
| ------- | ----------------------------------------------------------------------------------- |
| TAE3019 | `joining =`, `join` or `leave` inside a Tick                                        |
| TAE3020 | A join or leave refused (co-op off, full, slot taken, device owned, slot 0 leaving) |
| TAE2016 | `groupCamera` on a camera whose rig is follow, orbit or free (warning, once)        |
| TAE9029 | A slot joined and no Player Character Prefab was found (logged once per join)       |
| TAE9030 | A `localPlayers` option out of range or of the wrong type                           |
| TAE8007 | A Guest Seat was refused, or a slot without a seat acted in the Room (info)         |
| TAE8964 | Server: the Room was full for a Local Player (info)                                 |
| TAE8965 | Server: a malformed Local Player request (bad slot, more than four)                 |

Details and fixes: [errors.md](errors.md).

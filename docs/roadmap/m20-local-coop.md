# M20 Local Co-op

**Status:** in progress · **Depends on:** [M05](m05-ui-layer.md), [M10](m10-authority-actions-saves.md) · **Features:** 7 · [Roadmap](README.md)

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

## Dependencies

M05 (Binding Contexts, Screens, the input seams), M10 (ownership, Player lifecycle, Saves).

## Risks / open questions

- An ADR that separates Player, Account and connection is due before the M06 and M09 contracts, so
  several Local Players can share one connection and one Account (or a guest seat each).
- Two Players on one keyboard are limited by key rollover; the left-hand and right-hand Binding
  Presets exist since M05.
- How far the camera may pull back depends on the Perspective; the limit is set per Game.

## Related ADRs

[0019](../adr/0019-action-based-input.md), [0052](../adr/0052-binding-contexts-own-their-actions.md)

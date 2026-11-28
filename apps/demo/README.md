# Windup Playroom (demo game)

A small game built on ToyArtEngine the way a Game Developer builds one: it imports only
`@toyart/engine`. Design and milestone plan: [docs/demo-game.md](../../docs/demo-game.md).

```sh
deno task dev:demo     # from the repository root: http://localhost:5174
deno task build        # builds the sandbox and the demo (apps/demo/dist)
```

Controls: WASD / arrows / left stick move, Space / South jumps (Shelf 1), Shift / R1 dashes
(Tabletop). F3 toggles the debug overlay and F4 the physics debug view in dev builds.

## The look (M03)

- **Style per Level.** `tabletop` sets `style: "diorama"`, `shelfOne` sets `style: "storybook"`.
  The portal's Level switch applies the new Style Preset at the load (instant: the load already
  hides the cut).
- **Toy materials.** Each kit function takes a palette slot and a Material Family: lacquered `wood`
  for the table, boards, bookends and drawers, a `felt` rug with felt tufts, `paintedMetal` train
  rails, `paper` and `fabric` books, `glossyPlastic` toy blocks, a `vinyl` wind-up toy, gold
  `collectible` gears and an `emissive` portal pad. Every color is in `SHARED_PALETTE_SLOTS`, so
  both Levels render under either preset and every blend of the two.
- **Readability Roles.** `readability: { role }` tells the preset what to outline and what gets a
  blob shadow: the toy is `player`, gears are `collectible`, portal pads `interactive`.
- **Feel.** The toy has `squash`, `lean` and `toyLocomotion: { style: "hop" }`; the engine squashes
  it on landing with the active preset's amount. Gears spin and bob (`idleMotion`); collecting one
  bursts (`collectBurst`), plays its pickup squash and despawns 16 Ticks later (`despawnAfter`). A
  hard landing puffs dust (`landingPuff`).
- **Paper backdrop.** Shelf 1's back wall has Paper Cutout stars and clouds (parallax layer L2) and
  a window onto paper hills and sky (L3) that slide against the frame as the camera follows.
- **Quality Presets.** The HUD menu switches Low / Medium / High at runtime (`renderer.setQuality`,
  compiled before it is shown). `?quality=low|medium|high|auto` picks the starting preset; the
  default is `auto` (coarse pointer: low, else high, with an automatic step-down).

## Files

| Path                         | What lives there                                                                 |
| ---------------------------- | -------------------------------------------------------------------------------- |
| `main.ts`, `index.html`      | `createGame` with the demo Plugins, the first Level and the HTML HUD             |
| `src/components.ts`          | Game Components: `gear`, `portal`, `fallRespawn`                                 |
| `src/progress.ts`            | Resource `progress` (collected gears; survives Level loads)                      |
| `src/demo_plugin.ts`         | Plugin `demo`: registers the Components, the Resource and the Systems            |
| `src/systems/`               | One System per file: collect gears, despawn after, portals, landing rumble, fall |
| `src/player.ts`              | `windupPlayer(mode, position)`: the wind-up toy's spawn data                     |
| `src/levels/`                | `tabletop` (hub, top-down, Diorama), `shelfOne` (platformer, Storybook)          |
| `src/levels/graybox.ts`      | The static kit: blocks, decor, ramps, one-way edges, drawers                     |
| `src/levels/gameplay_pieces` | Gears, portals and portal arches                                                 |
| `src/levels/shelf_backdrop`  | Shelf 1's back wall, window and Paper Cutouts                                    |
| `src/hud/`                   | The HTML gear counter and Quality menu (UI is HTML over the canvas)              |
| `src/*_test.ts`, `e2e/`      | Headless tests and the Playwright route (`TOYART_E2E=1 deno task e2e`)           |

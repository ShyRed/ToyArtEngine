# Windup Playroom (demo game)

A small game built on ToyArtEngine the way a Game Developer builds one: it imports only
`@toyart/engine`. Design and milestone plan: [docs/demo-game.md](../../docs/demo-game.md).

```sh
deno task dev:demo     # from the repository root: http://localhost:5174
deno task build        # builds the sandbox and the demo (apps/demo/dist)
```

| Path                      | What lives there                                                      |
| ------------------------- | --------------------------------------------------------------------- |
| `main.ts`, `index.html`   | `createGame` with the demo Plugin, the first Level and the HTML HUD   |
| `src/components.ts`       | Game Components: `gear`, `portal`, `fallRespawn`                      |
| `src/progress.ts`         | Resource `progress` (collected gears; survives Level loads)           |
| `src/demo_plugin.ts`      | Plugin `demo`: registers the Components, the Resource and the Systems |
| `src/systems/`            | One System per file: collect gears, portals, landing rumble, respawn  |
| `src/player.ts`           | `windupPlayer(mode, position)`: the wind-up toy's spawn data          |
| `src/levels/`             | `tabletop` (hub, top-down), `shelfOne` (platformer), the graybox kit  |
| `src/hud/gear_counter.ts` | The HTML gear counter (UI is HTML over the canvas)                    |
| `src/*_test.ts`, `e2e/`   | Headless smoke tests and the Playwright route                         |

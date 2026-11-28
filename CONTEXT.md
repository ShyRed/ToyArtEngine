# ToyArtEngine

ToyArtEngine is a browser game engine (TypeScript client, C# server) for 3D and 2.5D games with a
handcrafted toy art look. This glossary is the ubiquitous language for code, docs, issues and agent
prompts: use these names exactly, and avoid the listed alternatives.

Implementation details live in [docs/architecture/overview.md](docs/architecture/overview.md) and
[docs/adr/](docs/adr/), not here.

## People and products

**Game Developer**:
A person or AI agent building a game with ToyArtEngine.
_Avoid_: User (ambiguous with Player), customer

**Engine Developer**:
A person or AI agent working on ToyArtEngine itself.
_Avoid_: Contributor (when the distinction matters)

**Player**:
A person playing a game built with ToyArtEngine, identified by an Account.
_Avoid_: User, client (a client is software)

**Player Character**:
The Entity with `playerInput` whose Character Controller the local Player's Actions drive (through
Character Intent). Say "Player Character" whenever an Entity is meant: a Player Character touches a
gear, enters a Camera Zone or is despawned; a Player is the person.
_Avoid_: Hero, avatar, "the Player" for the Entity

**Account**:
A Player's identity on a game's server: either a guest or a username/password account.
_Avoid_: Profile, login

**Game**:
One product built with ToyArtEngine: a server project plus a client project made from the template.
_Avoid_: App (reserved for engine-repo hosts such as the sandbox), title

**Project**:
The editable content of a Game stored by its server: Levels, Prefabs, Recipes and Assets.
_Avoid_: Workspace, solution (those are tooling terms)

## Simulation (ECS)

**World**:
The in-memory container of Entities that Systems run over (`world.spawn(...)`).
_Avoid_: Registry, ECS (as a noun for the container), scene

**Entity**:
An identity in a World that holds a set of Components and nothing else.
_Avoid_: GameObject, actor, node

**Component**:
A named, plain, serializable data object attached to an Entity (for example `transform`, `rigidBody`).
_Avoid_: Property, trait, script

**System**:
A function that runs every frame or tick over the Entities that have certain Components.
_Avoid_: Manager, controller, update loop

**Behavior**:
A Game Developer's own Component and/or System registered by name so the editor can attach it.
_Avoid_: Behaviour (spelling), script, custom logic

**Resource**:
A typed World singleton that is not an Entity (time, input state, the active Style Preset), read with
`world.resource(name)`.
_Avoid_: Singleton component, global, service

**Query**:
A cached, live set of the Entities that have certain Components and lack others
(`world.query({ with, without })`).
_Avoid_: Filter, view, archetype (as a name for the set)

**Phase**:
One of the fixed steps Systems run in each Frame: `input`, `preTick`, `tick`, `postTick` (the Tick
phases), `preRender`, `render`, `postRender`.
_Avoid_: Stage, pass, update loop

**Label**:
A named ordering group of Systems (for example `physics`) that other Systems order themselves against.
_Avoid_: Tag, group, system set

**Plugin**:
A bundle of Components, Resources, events, Systems and Behaviors added to a game in one call.
_Avoid_: Module, extension, addon

**Tick**:
One fixed simulation step; clients simulate at 60 Hz by default and the server ticks at 20 Hz by default.
_Avoid_: Frame (a Frame is one rendered image)

**Frame**:
One rendered image; frames run at display rate and interpolate between Ticks.
_Avoid_: Tick, update

**Simulation**:
The DOM-free kernel under every Game: registry, World, scheduler and fixed-step loop
(`createSimulation`). A World holds the data; the Simulation runs Systems over it; a Game wraps a
Simulation with a renderer, devices, Levels and automation.
_Avoid_: Engine (the whole product), runtime, world (for the kernel)

**Tween**:
A plain-data animation of one numeric Component field over time (`tween(world, entity, path, …)`),
stored in the Entity's `tweens` Component and advanced once per Tick.
_Avoid_: Animation (reserved for skeletal and clip animation), lerp job, interpolator

**State Hash**:
A hash of the Component data of the World (`hashWorld`, `game.stateHash()`), used to check that two
runs are identical. Visual Components are left out unless a caller lists them.
_Avoid_: Checksum, world digest

**Visual Component**:
A Component that holds presentation state only (`defineComponent(..., { visual: true })`): feel,
readability, Style Zones, Paper Cutouts, particles. Gameplay Tick Systems never read one, and the
default State Hash leaves it out, so presentation changes never change replays.
_Avoid_: Render component, cosmetic component, view data

## Content and places

**Game World**:
A persistent place Players inhabit, made of one or more Chunks. Either a Level or an Open World.
_Avoid_: World (that is the ECS container), map, realm, universe

**Level**:
A bounded Game World that is exactly one Chunk and never streams.
_Avoid_: Map, stage, scene, scenario

**Open World**:
An unbounded Game World made of many Chunks streamed around each Player.
_Avoid_: Sandbox, overworld, infinite map

**Scene**:
Reserved for the three.js render graph, which is derived from Components and never authored.
_Avoid_: Using "scene" for Levels, Game Worlds or saved content

**Prefab**:
A reusable, named set of Components (and child Entities) saved as an Asset and spawned many times.
_Avoid_: Template, blueprint, archetype

**Perspective**:
How a Game World is viewed and constrained: `full3d`, `topDown` (three-quarter view, mostly XZ) or
`sideScroller` (Z locked). Set by the Game and, since M02, optionally per Level (a Level may set it).
_Avoid_: Game mode, view mode, 2D mode

**Axis Lock**:
A constraint that stops a physics body moving or rotating along an axis, used to build 2.5D Perspectives.
_Avoid_: Plane constraint, 2D physics

**Character Controller**:
The kinematic mover for a player or NPC, with game-feel knobs (coyote time, jump buffering, variable
jump height).
_Avoid_: Player controller, movement script

**Character Intent**:
What a Character Controller is asked to do this Tick (move, jump held, jump and dash press Ticks):
pure input data written by the Player's Actions, AI, network or tests, never by physics.
_Avoid_: Command, input state

**Collision Layer**:
A named group of colliders (`world`, `player`, `prop`, ...) that decides which colliders interact;
everything collides except listed ignored pairs.
_Avoid_: Physics group, mask

**Trigger**:
A sensor collider that reports overlaps (`triggerEntered`, `triggerExited`) without blocking.
_Avoid_: Volume, zone (except Camera Zone and Style Zone)

**Moving Platform**:
A kinematic body driven along waypoints or spun (`platformPath`) that carries the characters standing
on it.
_Avoid_: Elevator object, mover

**One-way Platform**:
A collider that is passable from below and solid from above; characters drop through it with down +
jump.
_Avoid_: Jump-through, semi-solid

**Lane**:
The fixed Z of a body or character in the `sideScroller` Perspective; Axis Locks keep it exact.
_Avoid_: Track, depth plane

## Space and streaming

**Chunk**:
A fixed-size square cell of a Game World (default 64 m x 64 m, unbounded height) addressed by a Chunk Key.
_Avoid_: Tile, cell, region, sector

**Chunk Key**:
The integer grid coordinate `(x, z)` of a Chunk.
_Avoid_: Chunk ID, chunk index

**Streaming Ring**:
A distance band around the Player that decides a Chunk's state: simulate, render, low-detail, or unloaded.
_Avoid_: LOD ring, radius, zone

**Floating Origin**:
The shifting reference point near the active camera/player that rendering and physics positions are
relative to.
_Avoid_: Local origin, camera origin, world offset

**Recenter**:
Moving the Floating Origin (default when more than 1 km away) and shifting all physics bodies and render
objects by the offset in one step.
_Avoid_: Rebase, origin shift, teleport

**World Position**:
An Entity's absolute position in a Game World, stored as float64 in the `transform` Component.
_Avoid_: Global position, absolute coords

**Interest Management**:
Choosing which Entities each client receives, based on the Chunks near that client's Player.
_Avoid_: Culling (that is rendering), area of interest, relevancy

## Procedural generation

**Generator**:
A named, versioned function that turns a Seed and parameters into content.
_Avoid_: Procgen, builder, factory

**Critical Generator**:
A Generator whose output affects gameplay; it runs only on the server in C#, is deterministic, and its
output is sent to clients.
_Avoid_: Server generator, authoritative generator, deterministic generator

**Cosmetic Generator**:
A Generator whose output is purely visual or audible; it runs on the client in TS and need not match
across clients.
_Avoid_: Client generator, decoration generator, visual-only generator

**Recipe**:
A data Asset naming which Generators run, with which parameters, to produce a Chunk or an Asset.
_Avoid_: Preset (reserved for Style Presets), config, graph

**Seed**:
The integer that makes a Generator's output reproducible.
_Avoid_: Random state, salt

**Generator Version**:
The integer a Generator's author bumps whenever the same Seed and parameters would produce different
output.
_Avoid_: Revision, schema version

**Critical Data**:
The compact output of Critical Generators for one Chunk (for example heights, layout, spawn points).
_Avoid_: Server data, map data

**Edit Layer**:
The ordered list of changes (from Players or the editor) applied on top of a Chunk's generated content.
_Avoid_: Diff, delta, overrides, mods

**Kit Piece**:
A modular procedural building block (wall, floor, roof, fence, path) that snaps to others on a grid.
_Avoid_: Tile, module, block

## Art style

**Toy Art**:
The overall visual and audio style: soft light, rounded chunky forms, tactile materials, bouncy motion,
playful sound.
_Avoid_: Cartoon, low-poly, stylized (too vague)

**Style Preset**:
A named, complete set of style parameters (lighting, materials, outlines/rim, post effects, animation
feel, audio feel). Two ship: "Diorama" and "Storybook".
_Avoid_: Theme, skin, look, profile

**Preset Blend**:
A weighted mix of Style Presets plus per-parameter overrides that a Game actually uses.
_Avoid_: Custom preset, style mix

**Material Family**:
One of the 13 fixed surface kinds of the toy material (`felt`, `wood`, `vinyl`, `clay`,
`glossyPlastic`, `paintedMetal`, `glassMarble`, ...) whose shading values come from the Style Preset
and whose micro detail is one fixed Detail Recipe (`mesh.family`).
_Avoid_: Material type, material archetype, shader, surface preset

**Detail Recipe**:
The procedural micro-detail graph a Material Family always uses (`speckle`, `fuzz`, `grain`,
`fiber`, `glints`, ...); the Style Preset tunes only its scale and strength.
_Avoid_: Detail texture, noise preset

**Palette Slot**:
A named color of a Style Preset's palette (`felt-grass`, `hero-primary`) that Components reference
instead of a Hex value, so switching presets recolors the Game (`resolveColor`).
_Avoid_: Color name, swatch, theme color

**Shared Palette Slots**:
The Palette Slots every shipped Style Preset and shipped palette defines (`SHARED_PALETTE_SLOTS`);
content that uses only these renders under either preset and every Preset Blend.
_Avoid_: Common colors, base palette

**Style Color**:
A color in style data outside the palette that follows palette swaps: a hex, a Palette Slot id or a
palette key such as `horizon` (`rim.color`, grade lift, fog, sky).
_Avoid_: Color reference (for style fields), dynamic color

**Style Vector**:
The resolved style of one Tick as one flat array of numbers (OKLab colors, degrees, 0..1 weights for
switches), laid out from the Style Preset schema (`game.style.vector`). Blends, layers, zones and
transitions are lerps of it; render reads it.
_Avoid_: Style buffer, resolved preset (for the array), style state

**Palette Vector**:
The Palette Slot colors of one Tick (OKLab, three numbers per slot) kept next to the Style Vector
(`game.style.paletteVector`), so blends, layers and transitions move Palette Slots like any other
style value.
_Avoid_: Palette buffer, slot array, color table

**Style Layer**:
A weighted override pushed on top of the base style (`game.style.push`), with a priority and
optional fades; accessibility settings and Style Zones are Style Layers too.
_Avoid_: Style modifier, overlay (the Overlay is UI), filter

**Style Transition**:
A timed blend of the base style to a new Style Preset or Preset Blend, counted in Ticks
(`game.style.transition`, default 2 s).
_Avoid_: Crossfade, style tween, animation

**Style Zone**:
A box or sphere volume (`styleZone`) whose Style Layer weight rises as the Entity marked
`styleAnchor` (usually the Player Character) moves inside it.
_Avoid_: Biome volume, style trigger, style area

**Quality Preset**:
A named set of performance settings (`low`, `medium`, `high`) independent of the Style Preset; the
only thing that rebuilds shaders.
_Avoid_: Graphics preset, detail level

**Readability Role**:
What an Entity is for the Player's eye (`readability.role`: `environment`, `character`, `player`,
`interactive`, `collectible`, `hazard`); it decides outlines and blob shadows.
_Avoid_: Render role, entity type, layer

**Blob Shadow**:
The soft contact disc under characters and props, drawn on every Quality Preset even without shadow
maps.
_Avoid_: Fake shadow, drop shadow, contact shadow (for the feature)

**Animation Feel Profile**:
The `animation` section of a Style Preset: exaggeration, squash clamps, springs, lean, locomotion,
idle and cutout motion values the feel Components read.
_Avoid_: Animation settings, juice config

**Feel Pose**:
The derived per-Entity squash, lean, bob and offset (`feelPose`) that `animation.feel` computes every
Tick from the feel Components and render applies on top of `transform`.
_Avoid_: Animation offset, juice transform

**World Transformation Event**:
An authored, Game World-wide change of state and look (for example a frozen area thawing or day turning
to night) played as one staged transition.
_Avoid_: Cutscene, weather change, scene swap

**Paper Cutout**:
A flat textured card with edge thickness and an outline, used for props, side-scroller background layers
and effects.
_Avoid_: Sprite, billboard, card, decal

**Particle Preset**:
A named particle burst recipe (`collectBurst`, `landingPuff`, `dustMotes`, ...): shape, count,
motion, lifetime and Palette Slot colors (`PARTICLE_PRESETS`, `particleBurst`, `particleEmitter`).
_Avoid_: Particle effect, emitter type, VFX template

**Parallax Layer**:
One of the depth bands L0 (foreground) to L5 (clouds) of a side-scroller backdrop, plus the L6 sky;
a layer number on an Entity (`parallaxLayer`) tints it toward the horizon by the Style Preset.
_Avoid_: Background layer, depth layer, plane

**Reference Level**:
A sandbox Level that shows every Material Family, the character lineup, Kit Pieces and Paper Cutouts
under one Style Preset (`referenceDiorama`, `referenceStorybook`); the art-style review and the
Visual Baselines are made from it.
_Avoid_: Test scene, showcase, style gallery

**Visual Baseline**:
A committed reference image of one Reference Level case (Style Preset × Quality Preset) that visual
regression compares every capture against, per backend key.
_Avoid_: Golden image, snapshot (a Snapshot is network state), screenshot

## Multiplayer and authority

**Authority**:
The right to decide an Entity's state; the server always has final Authority and may reject changes.
_Avoid_: Control, ownership (Ownership is who simulates)

**Distributed Authority**:
The model where the server owns state and validates, while each client simulates the Entities it owns.
_Avoid_: Client authority, peer-to-peer, relay

**Owner**:
The single participant (one client or the server) that simulates an Entity and sends its updates.
_Avoid_: Controller, master, host

**Ownership Transfer**:
The server moving an Entity's Owner from one participant to another (for example a Player picks up an object).
_Avoid_: Handoff, possession, migration

**Room**:
One running instance of a Level with its connected Players (default limit 8, configurable).
_Avoid_: Lobby, match, session, server instance

**Snapshot**:
The server's state of the replicated Entities a client is interested in, at one Tick.
_Avoid_: Save, frame, state dump

**Save**:
Persisted Game World and Player state on the server.
_Avoid_: Snapshot, checkpoint (unless the game means a checkpoint)

**Prediction**:
A client simulating its owned Entities immediately, ahead of the server's confirmation.
_Avoid_: Client-side guessing, extrapolation

**Interpolation**:
A client smoothing Entities it does not own between received Snapshots.
_Avoid_: Extrapolation, lerping (as a name for the feature)

**Game Action**:
A request from a client for the server to validate and execute a rule (craft, trade, pick up loot).
_Avoid_: Command, RPC, Action (that is input)

**Rule Handler**:
A Game Developer's C# code on the server that validates and executes one kind of Game Action.
_Avoid_: Server script, authoritative logic, RPC handler

## Input

**Action**:
A named input intent such as `jump` or `interact`, pressed or released.
_Avoid_: Button, key, command

**Axis**:
A named analog input such as `move` (2D) or `zoom` (1D).
_Avoid_: Stick, joystick value

**Binding**:
A mapping from a physical control (key, gamepad button, touch zone) to an Action or Axis.
_Avoid_: Keymap, shortcut, hotkey

**Binding Context**:
A named, stackable set of Bindings (`gameplay`, `menu`, `editor`); the top of the stack wins.
_Avoid_: Input mode, input layer, action map

**Glyph**:
The icon or label for a Binding on the Player's current device, shown in UI prompts.
_Avoid_: Button icon, prompt image

**Haptic Preset**:
A named rumble effect (`thud`, `tick`, `buzz`) played on a gamepad or by phone vibration.
_Avoid_: Vibration pattern, force feedback preset

**Tick Device**:
The input device latched at the start of a Tick (`input.tickDevice`); Tick Systems read it, never
`input.device` (the Frame-current device), so device-dependent behaviour replays exactly.
_Avoid_: Current device (for Tick code), last device

**Interaction Modifier**:
A Tick-based reading of an Action beyond pressed and held: buffered press (`pressedWithin`), hold
time (`heldFor`), tap, double tap and chord (INP-05).
_Avoid_: Input trigger, gesture

**Input Recording**:
A sparse JSON record of the latched input of every Tick (Actions, Axes and the Tick device) that
replays a session exactly.
_Avoid_: Demo file, macro, input log

## Cameras

**Camera Rig**:
How a camera follows its target: three-quarter, side-scroller, follow, orbit or free (`camera.rig`;
`auto` picks one from the Perspective).
_Avoid_: Camera mode

**Used Camera**:
The one camera rendered this Frame: among cameras with `camera.active` the highest `priority`,
then the lowest EntityId. `active` only makes a camera a candidate. The helpers
`selectActiveCamera` and `activeCameraYawDeg` return and read the Used Camera (their names
predate the term).
_Avoid_: Active camera (for the winner), current camera

**Camera Zone**:
A Trigger that activates its camera while a Player Character is inside; that camera becomes the Used
Camera when its priority is the highest.
_Avoid_: Camera volume, camera trigger

**Trauma**:
A 0..1 screen-shake amount on a camera that gameplay adds to and that decays over time.
_Avoid_: Shake strength, screen shake value

**Zoom Punch**:
A 0..1 quick push-in of a camera on impacts that decays over time.
_Avoid_: Zoom kick

## UI and editor

**Overlay**:
The HTML/CSS layer above the canvas where all game UI lives.
_Avoid_: HUD layer, canvas UI, GUI

**Overlay Slot**:
A named region of the Overlay (for example `top-left`, `center`, `modal`) that a Game mounts DOM into.
_Avoid_: Panel, widget area, anchor

**Negative Control**:
A visual regression case that is deliberately wrong (outlines off, soft shading) and must fail the
comparator, proving the comparator is sensitive enough.
_Avoid_: Failing test, inverse test

**Automation API**:
The JSON-only control surface of a Game (`game.automation`, and `window.__toyart` in dev and
automation builds) that tests, Playwright and AI agents use to step Ticks, read and set Components,
inject input and capture images.
_Avoid_: Debug API, test hooks, backdoor

**Edit Mode**:
The state where simulation is paused and the in-game editor is active (toggled with F1).
_Avoid_: Editor mode, design mode, build mode

**Play Mode**:
The normal state where simulation runs and the editor is hidden.
_Avoid_: Game mode, runtime mode

## Assets and distribution

**Asset**:
A file-backed piece of content (mesh, texture, sound, music, Level, Prefab, Recipe) in a Project.
_Avoid_: Resource (that is an ECS singleton), file, content item

**Asset ID**:
The stable identifier of an Asset that survives renames and moves.
_Avoid_: Path, filename, GUID (as a name)

**Client Sync**:
The MSBuild step that copies the engine's TS source from the `ToyArtEngine.Client` NuGet package into a
Game's `client/.toyart/engine/` folder on restore/build.
_Avoid_: Vendoring, engine install, copy step

## Flagged ambiguities (resolved)

- **"World"** means the ECS container only. A place Players inhabit is a **Game World**.
- **"Player"** is the person; the Entity their Actions drive is the **Player Character**.
- **"Active camera"**: `camera.active` marks a candidate; the camera actually rendered is the
  **Used Camera**.
- **"Scene"** is only the derived three.js render graph. Authored content is a **Level** or **Game World**.
- **"Action"** is input. A server-validated request is a **Game Action**.
- **"Preset"** alone is ambiguous: say **Style Preset**, **Quality Preset**, or use **Recipe** for
  procedural parameters.
- **"Snapshot"** is network state at a Tick; persisted state is a **Save**.
- **"Ownership"** (who simulates) is not **Authority** (who decides); the server always has final Authority.
- **"Session"** is not a domain term. Use **Room** for a running Level instance and **Account** for identity.
- **"Behavior"** uses American spelling in code and docs.

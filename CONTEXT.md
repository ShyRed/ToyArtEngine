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
A person playing a game built with ToyArtEngine, identified by an Account. A Player is not an
Account: the Account is the stored identity, the Player a participant in a running Game (M09), and
several Local Players may share one connection
([ADR 0056](docs/adr/0056-accounts-players-and-connections-are-separate.md)).
_Avoid_: User, client (a client is software)

**Player Character**:
The Entity with `playerInput` whose Character Controller the local Player's Actions drive (through
Character Intent). Say "Player Character" whenever an Entity is meant: a Player Character touches a
gear, enters a Camera Zone or is despawned; a Player is the person.
_Avoid_: Hero, avatar, "the Player" for the Entity

**Account**:
An identity on a Game server, stored by the server: a Guest Account or a registered one (username
and password), with a display name, roles (`player`, `editor`, `admin`) and its copy of the
`settings` document. Access Tokens name Accounts.
_Avoid_: User, profile, player account, login

**Guest Account**:
An Account without username and password, kept by its Refresh Token cookie; an upgrade turns it
into a registered Account with the same id and data.
_Avoid_: Anonymous user, temporary account

**Game**:
One product built with ToyArtEngine: a server project plus a client project made from the template.
_Avoid_: App (reserved for engine-repo hosts such as the sandbox), title

**Project**:
The editable content of a Game: Levels, Prefabs, Recipes and Assets, declared by a Project
Definition. Stored by the server since M06 (one Project per server, `ToyArt:Project:Id`): in the
Content Folder in Development (Files Mode), in SQLite over the shipped content in Production
(Database Mode).
_Avoid_: Workspace, solution (those are tooling terms)

**Project Definition**:
The `defineProject({ ... })` object an app exports from its `toyart.project.ts`: where its Content
Folder is, its Plugins, Level Scripts, input Actions and start Level. The Game
(`createGame({ project })`), the importer, the schema and catalog tools and headless tests all read
this one object.
_Avoid_: Project config, project file, manifest (the Asset Manifest is generated)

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

**Tick Hold**:
A named hold on the Tick clock (`time.hold(reason)`) that stops Ticks while Frames keep running,
for example while a Level loads by Asset ID; the last release resumes without catch-up Ticks.
Separate from pausing.
_Avoid_: Pause (the Player's or the debugger's), freeze, load stall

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

**Work Queue**:
A named source of asynchronous engine work (Texture Bakes, Generation Pool jobs, Asset loads, ...)
with `pending`, `completed` and `whenIdle`, registered in the Game's **Work Queue Registry**
(`game.work`, Resource `workQueues`). Every such piece of work belongs to exactly one queue.
_Avoid_: job list, task queue, background work

**Settle**:
Waiting until no Work Queue has pending work for two quiet Frames in a row (`game.work.settle()`,
`__toyart.settle()`); the result is a **Settle Report** naming the queues it waited for and any
still pending. Tests and tools settle before they capture or measure.
_Avoid_: idle wait, sleep, waitForTimeout

## Content and places

**Game World**:
A persistent place Players inhabit, made of one or more Chunks. Either a Level or an Open World.
_Avoid_: World (that is the ECS container), map, realm, universe

**Level**:
A bounded Game World that is exactly one Chunk and never streams. It is one Chunk by document (its
`chunk` field), not by size: a Level may exceed 64 m. Written as a Level document (`level.*`) or
as code (`defineLevel`).
_Avoid_: Map, stage, scene, scenario

**Level Script**:
A Game Developer's setup function registered by name (`levelScripts` of the Project Definition) that
a Level document names in `script`; it runs after the Level's Entities spawn, like a code Level's
`setup`.
_Avoid_: Level code, level callback, scene script

**Spawn Point**:
An Entity with `spawnPoint { name }` where the Entities marked `atSpawnPoint` (usually the Player
Character) are placed when a Level loads or a Level Portal names it.
_Avoid_: Start position, respawn point (unless the Game means a checkpoint)

**Level Portal**:
A sensor Entity with `levelPortal` that requests another Level (by Asset ID or code Level name, with
a cut or a Tick-counted fade, optionally at a named Spawn Point) when an `atSpawnPoint` Entity enters
it.
_Avoid_: Door, teleporter, exit (for the Component)

**Open World**:
An unbounded (or bounded) Game World made of many Chunks streamed around each Player: a Level with
`settings.openWorld`, generated per Chunk from its Level Recipe (ADR 0086).
_Avoid_: Sandbox, overworld, infinite map

**Scene**:
Reserved for the three.js render graph, which is derived from Components and never authored.
_Avoid_: Using "scene" for Levels, Game Worlds or saved content

**Prefab**:
A reusable, named set of Components (and child Entities) saved as an Asset and spawned many times.
_Avoid_: Template, blueprint, archetype

**Prefab Instance**:
An entity entry with `"$prefab": "<Asset ID>"` (in a Level or another Prefab), or an Entity spawned
from it; its children get the Stable IDs `<instance id>/<child path>` and remember their Prefab in
`prefabInstance`.
_Avoid_: Prefab copy, clone, prefab reference

**Prefab Override**:
A per-instance patch of a Prefab Instance: Component keys on the instance entry patch the root,
`$overrides` patch children by path, `null` removes a Component. Not an Edit Layer.
_Avoid_: Override (alone; say Prefab Override, Style Preset overrides or Edit Layer), modification

**Prefab Variant**:
A Prefab based on another (`"base"`) that patches the base's entities by id and adds new ones only
with `"$add": true`.
_Avoid_: Child prefab, derived prefab, prefab subclass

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

**Chunk Content**:
The Entities of one Chunk in document form, with absolute World Positions: a Level's `entities`
section today, an Open World Chunk document in M13.
_Avoid_: Chunk data (that is Critical Data), tile content

**Streaming Ring**:
A distance band around the Player that decides a Chunk's state: simulate, render, low-detail, or unloaded.
_Avoid_: LOD ring, radius, zone

**Ring centre**:
The Chunk the Streaming Rings are centred on; it follows the Player with 16 m hysteresis.
_Avoid_: Player chunk, current chunk

**Chunk Summary**:
The low-detail terrain of a Chunk (17 × 17 samples with edits) sent for the low-detail ring.
_Avoid_: Heightmap preview, impostor, low-res chunk

**Stall**:
An owned Entity held at the border of a Chunk whose colliders are not built yet.
_Avoid_: Freeze, hitch, loading wall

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
Choosing which Entities each client receives, based on the Chunks near that client's Player
Character (M10: Chunks within Chebyshev distance 2).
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
A data Asset naming which Generators run, with which parameters, to produce a Chunk or an Asset; a
step Recipe chains steps (scatter, then placed Recipes), a single-Generator Recipe names one
Generator.
_Avoid_: Preset (reserved for Style Presets), config, graph

**Seed**:
The integer that makes a Generator's output reproducible.
_Avoid_: Random state, salt

**Generator Version**:
The integer a Generator's author bumps whenever the same Seed and parameters would produce different
output.
_Avoid_: Revision, schema version

**Generator pin**:
The Generator Version a Game World or a Chunk is fixed to (Open Worlds, ADR 0090); only an explicit
upgrade moves it.
_Avoid_: Lock, frozen version

**Critical Data**:
The encoded output of a Level Recipe's critical steps for one Chunk (for example heights, layout,
Gameplay Objects), sent to clients in `CriticalData` messages and dressed there (M12).
_Avoid_: Server data, map data

**Level Recipe**:
The Recipe a Level names in `settings.recipe` (name, world seed, overrides); its critical steps run
on the server for the Level's Chunk, its cosmetic steps on every client (M12).
_Avoid_: Level generator, map recipe

**Gameplay Object**:
A Critical Data object with a type, transform, variant seed, Proxy and loot table id, for example a
tree, rock, chest or spawn point (PROC-30).
_Avoid_: Prop (a Prop is a Prefab instance), spawnable

**Proxy**:
The box, sphere or capsule of a Gameplay Object that decides collision, pickup range and server
checks; never the dressed mesh.
_Avoid_: Hitbox, collision mesh

**Golden Hash**:
The recorded SHA-256 of a Critical Generator's output for one Generator Version, Seed, Chunk and
params; a changed hash without a version bump fails CI (QA-05).
_Avoid_: Snapshot, checksum

**Live Preview**:
Critical parameters of a Level Recipe that a Room uses instead of the saved ones until the Level is
saved or changed; the editor sends them while a Level Recipe is edited (PROC-29).
_Avoid_: Draft (a Draft is an unsaved editor document), hot reload

**Edit Layer**:
The ordered list of changes (from Players or the editor) applied on top of a Chunk's generated
content, or a Level's authored content.
_Avoid_: Diff, delta, overrides, mods

**Edit op**:
One entry of an Edit Layer (`place`, `remove`, `modify`, and since M13 `terrain` and `kitPiece`),
numbered by a per-Chunk sequence and applied in that order by the server and every client.
_Avoid_: Edit, patch, change event

**Compaction** (of an Edit Layer):
Folding superseded Edit ops of a Chunk into fewer ops; `compactedThrough` marks the last folded
sequence number.
_Avoid_: Squash, garbage collection, snapshot

**Kit Piece**:
A modular procedural building block (wall, floor, roof, fence, path) that snaps to others on a grid.
_Avoid_: Tile, module, block

**Generator Preset**:
A named, seed-less single-Generator Recipe (`tree.round-oak`) that gives a Generator's params a
look; always the full term, never "preset" alone.
_Avoid_: Preset (reserved for Style Presets and Quality Presets), template, variant

**Kit Set**:
A `kitPiece` Generator Preset that gives a family of Kit Pieces one look and one tiling mode
(`kit.hedge`).
_Avoid_: Tileset, kit (alone), palette

**Kit Grid**:
The `kitGrid` Component: the painted cells of one Kit Set on one plane of an Entity.
_Avoid_: Tilemap, brush layer

**Auto-tiling**:
Choosing each Kit Piece's shape (corner, edge, end, cross) from its painted neighbours; derived
when drawn, never stored.
_Avoid_: Autotile rules, smart tiles

**Generation Pool**:
The Web Workers (at most 4) that run Cosmetic Generators off the main thread; inline in headless
Games.
_Avoid_: Worker farm, job system

**Static Batch**:
The single generated meshes of one Chunk and Material Family merged into one draw.
_Avoid_: Merged mesh, combined mesh

**Bake Metadata**:
The Recipe, Generator Version, seed, params and mesh hash stored in a baked GLB, enough to
regenerate it identically.
_Avoid_: Provenance, bake info

**Texture Bake**:
A tileable RGBA8 detail texture (albedo variation, height gradient, cavity mask) that one **Bake
Recipe** (`stitching`, `grain`, `ripples`, `layerLines`, `glaze`, `paintedStrokes`, `speckle`,
`lumps`) renders on the GPU at load, for a Material Family (`materials[family].bake`) or a mesh
part (`MeshData.bake`); the pattern scale of surface detail, cached in the Generation Cache;
cosmetic only.
_Avoid_: Procedural texture (also the per-pixel shader detail of PROC-12), texture cache, Detail
Recipe (the M03 micro-scale shader detail)

**Generation Cache**:
The best-effort IndexedDB store `toyart-generation` that keeps Texture Bakes, Toy Figure meshes and
face atlases, Impostor atlases and the Generation Pool results of shipped Generators between page
loads, keyed by recipe or Generator version, params, seed, size and backend kind (a pool result:
by the whole job); any failure falls back to generating, and it never holds critical data.
_Avoid_: Bake cache, asset cache (Assets are imported files)

**Mesh Detail**:
The per-vertex ambient occlusion, curvature and edge wear (`MeshData.detail`) that `finishMesh`
computes for every generated mesh in the Generation Pool, read by the toy material.
_Avoid_: Vertex AO (only one of its channels), baked lighting

**Toy Figure**:
A skinned toy character made by the Toy Figure Generator (`toyFigure@1`, Component `toyFigure`)
from a seed and a spec: an **archetype** (toy `humanoid` or round `critter`), body proportions,
**figure parts** (hat, hair, tool, backpack) and a set of Face Decals, on the **Toy Rig** (the one
14-bone skeleton every archetype shares) and animated by one shared, retargeted clip set.
_Avoid_: Avatar, procedural character, NPC (an NPC is a behaviour, not a look)

**Face Decal**:
One **expression** of a Toy Figure (neutral, blink, happy, hurt, surprised, talk) drawn from a
per-figure atlas on its face and swapped by `face.<expression>` Animation Events, a uniform change.
_Avoid_: Face texture, emote

**Grass Field**:
A `grassField` Entity: grass blades built on the GPU over an area, with a painted density grid,
wind, and bending around **Grass Benders** (`grassBender`, which every Character gets by default);
Open World Chunks grow implicit fields from the terrain's grass weight. Scaled by the Quality
Preset, never removed by it.
_Avoid_: Grass system, foliage (foliage also means plants and trees), felt tufts (the M03 scatter)

**Impostor**:
A card showing a baked hemi-octahedral image of a generated tree, bush or rock that replaces its
meshes beyond the Quality's Impostor distance, cross-faded by dither. A **species** is one Recipe
marked `"impostor": true` plus its variant seed.
_Avoid_: Billboard (only one Impostor kind), sprite, LOD (a LOD is a simpler mesh)

**Impostor Variant**:
One of a few fixed seeds (`impostorVariants`, default 6) that the derived placements of an
Impostor Recipe share, so a species bakes a handful of atlases instead of one per placement.
Cosmetic only; an authored seed is kept.
_Avoid_: Impostor LOD, atlas variant

**Owner Batch**:
One instanced draw of the near Impostor owners of one species, part and cell; fading or hiding an
owner changes its instance state, never the draw count.
_Avoid_: owner group, near batch

**Decor Cell**:
The 32 m bin a large decor placement is split into so the CPU can cull it by cell.
_Avoid_: decor chunk (a Chunk is the streaming unit), tile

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
A named set of performance settings (`low`, `medium`, `high`, and since M21 the opt-in `ultra` that
the engine never picks on its own) independent of the Style Preset; the only thing that rebuilds
shaders.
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

**Animator**:
The authored visual Component `animator` that names an Animation Graph and sets speed and stepping
for a skinned or morphing model.
_Avoid_: Animation controller, mixer, animation player

**Animator Pose**:
The derived visual Component `animatorPose` that `animation.animator` computes every Tick: live
params, states, phases, weights, Pose Rows and procedural morph weights. Never authored, never saved.
_Avoid_: Animation state (for the Component), mixer state

**Animation Graph**:
A document Asset (`anim.*`) describing an Animator: params read from Component values, layers,
states with clips or Blend Spaces, transitions, clip events and a blink.
_Avoid_: State machine asset, animation controller, blend tree

**Animation Clip**:
One named animation of a glTF mesh (`idle`, `walk`, `run`, ...), authored at 30 fps; its duration
comes from the Asset Manifest.
_Avoid_: Animation (alone), action, take

**Blend Space**:
An Animation Graph state that mixes clips by one or two params (`blend1d`, `blend2d`), for
example idle, walk and run by speed.
_Avoid_: Blend tree, locomotion blend

**Native Speed**:
The movement speed (m/s) at which a Blend Space point's clip looks right (`nativeSpeed`); the clip
plays at `speed / nativeSpeed`, clamped to 0.5–1.6, to limit foot sliding.
_Avoid_: Clip speed, playback rate (for the authored value)

**Pose Row**:
One weighted clip sample `{ clip, time, weight, layer }` in an Animator Pose; render samples and
blends Pose Rows, nothing else.
_Avoid_: Animation track, keyframe

**Animation Event**:
The typed event `animationEvent` emitted when the dominant clip of a state crosses an authored
time (`footstep`); for visual consumers (particles, later sound) only, never gameplay.
_Avoid_: Clip callback, animation notify

**Stop-motion Stepping**:
Showing an Entity's pose and Feel Pose at a reduced rate (`steppingFps`, for example 12 fps "on
twos") while simulation runs at the full Tick rate; visual only.
_Avoid_: Frame skipping, low frame rate, choppy mode

**World Transformation Event**:
An authored, Game World-wide change of state and look (for example a frozen area thawing or day turning
to night) played as one staged transition: a `worldTransformation` Data Document of timed stages
(style, music, SFX, particles, Signals, Component patches) that sets a World Flag. Online the server
starts it for every client on the same Tick; a Player who joins later sees its end state at once.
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

**Lighting Mood**:
A named, static lighting set inside a Style Preset (`moods`; key and back light, hemisphere, sky,
fog and haze, shafts, grade) that a Level, Style Layer or Style Zone picks with `mood` and that is
expanded into values before blending, so Moods cross-fade like other style sections.
_Avoid_: Time of day (an animated cycle, STY-12), weather, lighting preset

**Environment Light**:
Image-based light from the resolved sky and Lighting Mood (`renderer.environment`): an
**environment map** (a procedural sky cube, prefiltered when the light changes) for glossy
reflections and a **light probe** (spherical harmonics computed every Frame) for ambient light.
_Avoid_: Skybox (the visible sky), IBL texture, ambient light (the M03 ambient floor)

**Light Shaft**:
Visible light falling through openings and canopy: **god rays** (a screen-space post stage on
`high` and `ultra`) or Shaft Cards below, both coloured and weighted by the style's `shafts`.
_Avoid_: Volumetric light (nothing is ray-marched through a volume), sunbeam

**Shaft Card**:
An additive card (`shaftCard`) that fakes a Light Shaft at `low` and `medium`, where the god-ray
pass does not run.
_Avoid_: God ray (the screen-space pass), light beam

**Look Target**:
A written, measurable description of one finished scene in `docs/art-style/look-targets.md`
(LT-1 to LT-4), with a sandbox **Look Target Level** that is a Visual Baseline case and part of
the Art Review.
_Avoid_: Reference image, mood board (boards stay outside the repository), Reference Level (that
one checks rules, not finish)

**Art Review**:
The project owner's approval of a milestone's `deno task art:sheet` contact sheet (the **Art
Review sheet**: one row per subject, one column per Quality, with labels); the one exit criterion
of M21 and M22 that CI cannot tick.
_Avoid_: Visual QA, art sign-off by CI

## Documents and serialization

**Data Document**:
A persisted JSON value with the envelope `type`, `formatVersion`, optional `$schema` and (for
Assets) `id`: Levels, Prefabs, Animation Graphs, the Asset Manifest, Asset Sidecars, World Dumps.
Written in canonical JSON; MessagePack is the same value in binary.
_Avoid_: JSON file (for the concept), config, save file

**Format Version**:
The integer `formatVersion` of a Data Document's format; an engine refuses a newer one and
migrates an older one on load.
_Avoid_: Schema version (Components have a version), revision

**Migration**:
An ordered, pure function that upgrades a Data Document from one Format Version, or one Component's
data from one Component version, to the next, declaring the fields it moves or removes so no field is
dropped silently.
_Avoid_: Upgrade script, converter; never "migration" for an Ownership Transfer

**Stable ID**:
The persistent identity of an Entity (`uid` Component, written `"id"` in documents): kebab
segments joined by `/` (`crate-1/lid`), unique per World, never reused for another meaning
(`retiredIds`). Code-spawned Entities have none unless the code adds one.
_Avoid_: EntityId (that is the in-memory number), GUID, name

**Local Reference**:
A machine-written Entity reference `"~<n>"` inside one Save or World Dump, for an Entity without a
Stable ID; valid only inside that document.
_Avoid_: Temp ID, index reference

**World Dump**:
A `worldDump` Data Document of the whole World or a selection (`game.dumpWorld()`,
`toyart.dumpWorld()`), with every Component and field, for bug reports, tests and agents.
_Avoid_: Snapshot (network state), Save (persisted state), state export

**Engine Catalog**:
The generated `schemas/engine-catalog.json` (`deno task catalog`): every Plugin, Component,
System, Resource, event, Behavior, Generator, default Action, document format, asset type and error
code, so agents discover the API without reading code.
_Avoid_: API dump, registry export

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

**Open World Room**:
The one shared Room that hosts an Open World Level (default limit 64 Players,
`ToyArt:MaxPlayersPerWorld`); join, quick join and create all land in it.
_Avoid_: World server, shard, instance

**Chunk slot**:
An Open World Room's in-memory state of one Chunk (Loading, Active, Idle); evicted after 120 s
without Players.
_Avoid_: Loaded chunk, chunk cache, region

**Guest Seat**:
A Local Player 1–3 seated in a Room on the same Realtime Connection as Player 1 (M20, protocol v5):
a full Player for ownership, Interest Management, Room limits and Rule Handlers, with no Player
Save of its own ([ADR 0102](docs/adr/0102-local-players-join-rooms-as-guest-seats.md)).
_Avoid_: Sub-account, split connection, secondary player

**Join Code**:
The short code (4 characters) that names an open Room for joining.
_Avoid_: Room password, lobby code

**Realtime Connection**:
The WebSocket between a client and the Game server (`/ws`).
_Avoid_: Socket (for the concept), session (that is a sign-in)

**Resume Token**:
The single-use secret a client sends to take its Player back after a dropped connection, within the
grace window.
_Avoid_: Session token, reconnect key

**Snapshot**:
The server's state of the replicated Entities a client is interested in, at one Tick.
_Avoid_: Save, frame, state dump

**Save**:
Persisted Game World and Player state on the server.
_Avoid_: Snapshot, checkpoint (unless the game means a checkpoint)

**Player save**:
The persisted state of one Account in one Game World: Level, Player Character position, inventory
and the Game's own Player data. Joining that Game World again continues from it.
_Avoid_: Profile, character save, save slot (slots come later)

**Game World id**:
The name a Room's persistent state is stored under; in Rooms it is the Room's Level key, so every
Room of one Level shares one Game World.
_Avoid_: World id (the ECS World is not persisted), Room id

**Prediction**:
A client simulating its owned Entities immediately, ahead of the server's confirmation.
_Avoid_: Client-side guessing, extrapolation

**Interpolation**:
A client smoothing Entities it does not own between received Snapshots.
_Avoid_: Extrapolation, lerping (as a name for the feature)

**Net Id**:
The per-Room integer that names a replicated Entity on the wire.
_Avoid_: Network entity id, Stable ID (that is the document identity)

**Owned Update**:
An Owner's state of the Entities it simulates, sent at the server's tick rate.
_Avoid_: Input packet, client snapshot

**Correction**:
The server's answer to an Owned Update that failed a sanity check, carrying the last accepted state.
_Avoid_: Rollback, reconciliation (that is the client's handling)

**Remote Copy**:
The Entity a client shows for a replicated Entity it does not own (marked `netRemote`).
_Avoid_: Ghost, proxy, puppet

**Game Action**:
A request from a client for the server to validate and execute a rule (craft, trade, pick up loot).
_Avoid_: Command, RPC, Action (that is input)

**Rule Handler**:
A Game Developer's C# code on the server that validates and executes one kind of Game Action.
_Avoid_: Server script, authoritative logic, RPC handler

**Networked Entity**:
A Level (or Edit Layer placed) Entity with the `networked` Component, which the server reads from
the Level document and binds to every client's copy by Stable ID, so all Players share it (M10).
Its Owner is a Delegate, the Player holding it, or the server.
_Avoid_: Synced object, replicated prop, network object

**Delegate**:
The client the server picks to simulate a delegated Networked Entity that no Player holds (NPCs,
props): the connected Player with the lowest round-trip time. Delegated simulation is the Delegate
owning such an Entity.
_Avoid_: Host, master client, simulation owner

**Held**:
Owned by a Player because that Player requested ownership and was granted it (picked up, carried);
other Players' requests are denied until it is released or goes idle.
_Avoid_: Locked, grabbed (as a state name), possessed

**Entity message**:
A typed message (damage, push, interact) a client sends to an Entity, which the server routes to
whichever client owns it, optionally checked by C# on the way.
_Avoid_: RPC, Entity event, remote call

**Game protocol**:
A Game's own wire vocabulary declared in its `protocol/schema.ts`: Game Actions, Game events, Entity
messages, data tables and server-visible Components, with its own `protocolVersion` and lock;
codegen writes the TS and C# for it.
_Avoid_: Game messages, custom protocol, mod protocol

**Game tag**:
The integer (10000 or higher) that names one Game Action, Game event or Entity message of a Game
protocol inside the engine's messages; engine tags are 1–9999.
_Avoid_: Message id (that names an engine message), opcode

**Data table**:
Typed rows (items, enemies, loot) declared in a Game protocol and stored as a
`content/tables/*.table.json` Data Document, read by client code and Rule Handlers alike.
_Avoid_: Database table (that is SQLite), spreadsheet, config

**Server-visible Component**:
A replicated Component a Game protocol declares with `serverComponent`, so the server can decode it
for Rule Handlers; every other Component stays an opaque blob on the server.
_Avoid_: Server Component, typed Component

**Host**:
The Player of a Room who may start a Level change: the Player whose Account created the Room, else
the member who joined earliest. Not an Owner and not the server process.
_Avoid_: Owner, room admin, server host (for this role)

**Level change**:
The Room moving all its Players to another Level together: every client loads it and reports
ready, and play starts when all are ready or the ready check (30 s) times out.
_Avoid_: Map change, scene switch, Level request (that is one client's local load)

**Invite link**:
A URL of the Game with the Room's Join Code in the fragment (`#join=CODE`), which signs in a guest
if needed and joins that Room.
_Avoid_: Room URL, share code, invite code

## Server, accounts and Project storage

**Session**:
One sign-in of an Account: a Refresh Token family, revoked by sign-out or when a used Refresh Token
is presented again.
_Avoid_: Login (as a noun), connection (that is a Realtime Connection), Room

**Access Token**:
The short-lived (15 min) HMAC-signed `tae1` token that names an Account and its Session; held only
in client memory and sent only in the `Authorization` header and in the `Hello` of a Realtime
Connection.
_Avoid_: JWT, bearer (alone), auth token

**Refresh Token**:
The long-lived random value in the httpOnly `toyart_refresh` cookie that renews an Access Token;
stored hashed on the server and rotated on every use.
_Avoid_: Remember-me token, session token

**Project Document**:
A Data Document that is an Asset of the server's Project (`level.`, `prefab.`, `anim.` or `data.`
Asset IDs), read and written through the Project API.
_Avoid_: File, resource, project file

**Revision**:
An opaque version token of a Project Document (`sha256-<hex>` or `r<n>`) that a save must name to
succeed; clients compare it and never parse it.
_Avoid_: Version (that is `formatVersion`), etag (alone)

**Files Mode**:
The Project store that reads and writes the Game's Content Folder (the Development default), so
server-side edits land in git.
_Avoid_: Dev storage, local mode

**Database Mode**:
The Project store that keeps Revisions in SQLite over the read-only shipped Content Folder (the
default outside Development).
_Avoid_: Production storage, cloud mode

**Dev Proxy**:
The Development-only part of the server that forwards every request no endpoint handles to the
Vite dev server (WebSocket HMR included) and starts Vite when nothing answers, so the browser sees
one origin.
_Avoid_: Reverse proxy (in general), Vite middleware

**Upload Validation**:
The checks every uploaded Asset passes before anything is stored: magic-byte sniffing, size, image
dimensions and glTF structure.
_Avoid_: Virus scan, file check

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
A named, stackable owner of Actions and Axes (`gameplay`, `menu`, `blocked`, `editor`, or one a Game
defines); every Action and Axis belongs to exactly one. The top active context consumes the
controls it binds, `block` hides the contexts below, `pass` lets unbound controls through. A switch
releases every Action that lost its context and suppresses controls still held.
_Avoid_: Input mode, input layer, action map

**Binding Preset**:
A named, conflict-free set of Bindings a Player can apply at once (`default`, `keyboardLeftHand`,
`keyboardRightHand`, `gamepadLeftHalf`), for example for one-handed play.
_Avoid_: Layout, scheme, control scheme

**Active Device**:
The Frame-current input device (`input.device`: keyboardMouse, gamepad or touch) that drives Glyphs
and UI hints; it switches in the Frame the Player uses another device.
_Avoid_: Last device, current device (for Tick code use Tick Device)

**Glyph**:
The icon or label for a Binding on the Player's Active Device, shown in UI prompts
(`<toy-glyph action="jump">`); drawn from the Game's Glyph Set, else from the engine's
vendor-neutral, position-based defaults.
_Avoid_: Button icon, prompt image

**Glyph Set**:
A replaceable `glyphSet` Data Document (`*.glyphs.json`, `data.glyphs-*`) that describes a Game's
own Glyphs per control as structured data (keycap labels, face positions, path data), never markup.
_Avoid_: Icon pack, button sprites, glyph atlas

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

**Local Player**:
One of up to four Players sharing one device and one screen (local co-op, M20), in a slot 0–3 with
an Input of their own and exclusive devices (one gamepad, the keyboard, a keyboard half, or touch
for slot 0); slot 0 alone reads every device. A Player Character reads its Local Player's input
through `playerInput.slot`.
_Avoid_: Split-screen player, seat, controller N

**Menu Owner**:
The Local Player whose press opened a Screen: navigation, confirm, back and Glyphs of that Screen
read the Menu Owner's Input, and every other Local Player's Input is blocked while it is open
(slot 0 when one Player plays).
_Avoid_: Menu player, focus owner, active player

**Device Loss**:
A Local Player's gamepad disappearing: the Player becomes `deviceLost` (neutral input, a reconnect
prompt) until a button on a free gamepad restores it; the `deviceLost` option pauses that Player or
the whole Game.
_Avoid_: Disconnect (that is the network), controller dropout

**Input Recording**:
A sparse JSON record of the latched input of every Tick (Actions, Axes and the Tick device) that
replays a session exactly.
_Avoid_: Demo file, macro, input log

## Cameras

**Group Camera**:
One shared camera that frames every Local Player (the `groupCamera` Component): it follows the
group centre, pulls back as they spread up to its limit (`maxDistance`, by default 1.8 × the rig's
distance), then keeps stragglers in frame by its Keep-in-Frame Rule (REN-32, M20).
_Avoid_: Split-screen camera, party camera

**Keep-in-Frame Rule**:
What a Group Camera does at its limit (`groupCamera.keepInFrame`): `push` removes movement that
would leave the frame, `catchUp` respawns a Player who stayed outside for `catchUpSeconds` beside
the group.
_Avoid_: Leash, tether, camera wall

**Anchor Subset**:
The Players a Group Camera keeps framed once not all of them fit at its limit: the largest group
that fits, ties going to the one farthest along `progress`, then to the lowest slot.
_Avoid_: Leader, main player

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

## Audio

**Audio Unlock**:
Creating and starting the audio context inside the first user gesture (click, key press or touch);
nothing makes a sound before it (ADR 0092).
_Avoid_: Audio init, autoplay unlock

**Sound Reference**:
The one string that names a sound: an `audio.*` Asset ID, `sfx.<preset>` (an SFX Preset) or
`feel.<role>` (a role of the active Style Preset's Audio Feel) (ADR 0094).
_Avoid_: Sound ID, sound path, sound key (the voice pool's internal key)

**Bus**:
A named mixer channel (`master`, `music`, `sfx`, `ui`, `ambience`, `voice`) with volume, mute and
low-pass; every voice plays on one Bus, and every Bus feeds `master`.
_Avoid_: Channel, group, mixer track

**Ducking**:
Lowering one Bus while sounds play on another, for example music under speech (`voice` lowers
`music` by 6 dB by default) (ADR 0095).
_Avoid_: Sidechain, auto-volume

**Mix Snapshot**:
A named partial mix (volume and low-pass per Bus) applied with a fade, such as `pause` and
`underwater`; at most one is active.
_Avoid_: Mix preset, audio state

**Voice**:
One playing sound in the voice pool (32 slots, 16 on Quality low); music and Ambience Beds play
outside the pool.
_Avoid_: Sound instance, channel

**Voice Stealing**:
Ending a Voice early (a 10 ms fade) to make room for a new one: the oldest of the same sound past
its limit, else the lowest priority.
_Avoid_: Voice culling, preemption

**SFX Preset**:
A named parameter set the SFX synth renders into a toy sound (`sfx.boing`); 16 ship, Games define
their own (ADR 0093).
_Avoid_: Sound preset, synth patch

**SFX Variant**:
One of the cached seeded renders of an SFX Preset (4 per preset); each play picks one and adds
pitch and volume jitter.
_Avoid_: Sound variation, sample

**Audio Feel**:
The audio section of a Style Preset: reverb, Bus trims, music style, Listener placement, stereo
width, SFX pitch and the Sound Reference of each SFX role (`feel.jump`, `feel.land`, ...).
_Avoid_: Sound style, audio theme

**Listener**:
Where the Player hears from: the Entity with an `audioListener`, else the camera target or the
camera plane as the Audio Feel says, facing the camera's direction.
_Avoid_: Ears, audio camera

**Reverb Zone**:
An area (`reverbZone`) that changes the reverb, and optionally muffles sounds, while the Listener is
inside it.
_Avoid_: Reverb volume, echo zone

**Ambience Zone**:
An area (`ambienceZone`) with an area's background sound: its **Ambience Bed** (a looping sound
on the `ambience` Bus, faded by how far inside the Listener is) and its **Ambience Emitters** (one-shots
fired at random intervals at random points around the Listener).
_Avoid_: Ambient volume, sound zone

**Surface**:
The sound family of a body for impacts (`felt`, `wood`, `plastic`, `ceramic`, `paper`, `gelWater`,
`metal`); `impactSound.surface` names it, or `auto` derives it from `mesh.family`.
_Avoid_: Physics material, impact material

**Caption**:
The text of an important sound or a speech line, as a String Table key on the sound.
_Avoid_: Sound label, closed caption (for the text itself)

**Subtitles**:
The on-screen lines (`ui.subtitles`) that show Captions; speech and sound Captions are switched
separately in the accessibility settings.
_Avoid_: Caption box, closed captions

**Sound Cue Indicator**:
An arrow on a ring near the screen edge (`ui.soundCues`) that shows the direction a spatial sound
comes from, with its Caption under it.
_Avoid_: Audio radar, sound arrow

**Music Score**:
A piece of adaptive music: a tempo, a meter, Music Layers and Music Sections whose layers hold
either a Stem or note events; procedural songs, MIDI Songs and stems all play as Music Scores
(ADR 0098).
_Avoid_: Song file, track (an M14 music track is one `audio` Asset), cue sheet

**Music Layer**:
A named vertical part of a Music Score (`base`, `rhythm`, `melody`, `sparkle`, `tension`,
`world`, or a Game's own) that enters when the Intensity reaches its threshold or when forced on
with `setLayer`; it changes only on bar boundaries.
_Avoid_: Track, channel, stem (the recording a layer may hold)

**Music Section**:
A horizontal part of a Music Score, a number of bars, followed by its `next` section; switches
with `setSection` wait for the next bar boundary.
_Avoid_: Segment, part, cue

**Intensity**:
The 0..1 value (`game.audio.music.intensity`) that decides which Music Layers play; set from
gameplay, applied on the next bar boundary.
_Avoid_: Music level, energy, excitement

**Stem**:
A recorded `audio` Asset that a Music Layer plays in a Music Section, looping with the section and
locked to the Music Clock.
_Avoid_: Music track, loop file

**Music Clock**:
The mapping of the current music's beats and bars to the audio clock, read at the heard time
(output latency removed); gameplay reads it as the `musicTime` Resource (ADR 0099).
_Avoid_: Metronome, beat timer, conductor (the runtime part that plays a Music Score)

**Beat Event**:
A notice that a beat of the music was heard: the `musicBeat` ECS event each Frame, or an
`onBeat` listener call on a timer aimed at the heard time; `musicSection` and `onSection` report
section changes.
_Avoid_: Tick (a simulation step), beat callback

**Music Style**:
The rule set of the procedural sequencer (tempo range, keys, scales, progressions, form,
instruments per layer, melody rules), named by a kebab-case id such as `cozy-village`; the Audio
Feel's `musicStyle` names the default one.
_Avoid_: Genre, music preset, music theme

**Motif**:
The short figure (4–8 notes over one or two bars, as scale degrees) a generated song is built
around; the lead states it and varies it, and a new area of the same Music Style draws a new one.
_Avoid_: Hook, riff, theme

**Toy Instrument**:
A playable instrument of the music system: a pitched SFX Preset tuned to a base note with a range,
or a drum kit of one SFX Preset per piece; 11 ship (`musicBox`, `marimba`, `feltDrums`, ...).
_Avoid_: Patch, program (a General MIDI number), voice (the SFX pool's)

**Pitch Zone**:
One cached render of a pitched Toy Instrument, every 3 semitones of its range; a note plays the
nearest zone with a small playback-rate change (ADR 0097).
_Avoid_: Sample, key zone, note buffer

**Music Zone**:
An area (`musicZone`) that plays its own music (a Music Style area, a MIDI Song, a track or a
score, or silence) and may set the Intensity while the Listener is inside; the highest priority
wins.
_Avoid_: Music trigger, music area, music volume

**MIDI Song**:
A parsed Standard MIDI File (`MidiSong`: tempo map, meter and note events) from a `midi` Asset or
bytes; `midiToScore` turns it into a Music Score through the General MIDI mapping.
_Avoid_: MIDI track (one track chunk of the file), MIDI clip (the loaded bytes)

## UI and editor

**Overlay**:
The HTML/CSS layer above the canvas where all game UI lives.
_Avoid_: HUD layer, canvas UI, GUI

**Overlay Slot**:
One of the eleven named regions of the Overlay that a Game mounts DOM into (`ui.mount`):
`top-left`, `top`, `top-right`, `left`, `center`, `right`, `bottom-left`, `bottom`,
`bottom-right`, `modal`, `toast`.
_Avoid_: Panel, widget area, HUD zone

**Player Colour**:
The colour and number of a Local Player (`LOCAL_PLAYER_COLORS`, `--toy-player-1..4`), always shown
together ("P2" in blue) on HUD panels, badges, off-screen arrows and Glyphs, so it never relies on
colour alone.
_Avoid_: Team colour, player tint

**Safe Area**:
The part of the viewport not covered by notches, rounded corners or system bars
(`env(safe-area-inset-*)`, the `--toy-safe-*` variables); Overlay Slots and touch controls stay
inside it.
_Avoid_: Safe zone, notch area, padding

**Anchor**:
An Overlay element that follows the screen projection of an Entity's rendered transform or of a
World Position (`ui.anchor`), such as a prompt over a chest or a damage number.
_Avoid_: Billboard, world label, nameplate (as the general term)

**Bound Value**:
A selector over game state plus its last result (`ui.bind(selector)`), re-evaluated once per Frame
by `ui.flush`; watchers and DOM writers run only when the result changed.
_Avoid_: Binding (that is input), observable, signal, store

**UI Cell**:
A small box of UI-owned state (`ui.cell(initial)`, such as a selected tab) that selectors read;
setting it writes no DOM until the next flush. Game state that is saved or hashed never lives in
one.
_Avoid_: UI state (alone), signal, store

**UI Theme**:
The `--toy-*` CSS custom properties on a Game's Overlay root, written from the evaluated Style
Vector (or a pinned Style Preset), so UI follows the art style.
_Avoid_: Theme (alone), skin, stylesheet

**Screen**:
A full UI state on the Screen Stack, defined with `defineScreen` (a pause menu, a title screen, a
dialog); a modal Screen pushes its Binding Context and makes everything below it inert.
_Avoid_: Page, view, menu state, window

**Screen Stack**:
The per-Game stack of open Screens (`ui.screens`: push, pop, replace, `openOn`); the top Screen has
focus and its Binding Context is active.
_Avoid_: Navigation stack, router, menu stack

**Focus Group**:
A container of a Screen whose items keyboard arrows, D-pad and left stick move focus through with a
roving tabindex (`host.focusGroup(container)`); navigation crosses groups at their edges.
_Avoid_: Spatial navigation, tab order, focus zone

**Choice Stepper**:
A menu control that steps through a few values with left and right (`choiceStepper`, a
`role="slider"` with `aria-valuetext`), used in Game menus instead of a native select.
_Avoid_: Dropdown, select, spinner

**Toast**:
A short, timed notification in the `toast` Overlay Slot (`ui.toasts.show`), read aloud through the
Overlay's live region.
_Avoid_: Snackbar, popup, alert (as the general term)

**Loading Screen**:
The Overlay panel shown during a Level load after `start()`, with progress. It is not a Screen: it
is not on the Screen Stack and pushes only the `blocked` Binding Context.
_Avoid_: Splash (that is the static page shown before `start()` resolves), loader

**Loading Tip**:
One String Table key shown at a time on the default Loading Screen, changing every few seconds
(`DefaultScreensOptions.loadingTips`, default `engine.tip.1..5`).
_Avoid_: Hint (that is an input prompt), loading message

**Title Backdrop**:
What shows behind the default title Screen: the start Level rendering with its Ticks held and the
camera slowly orbiting (`live`), one held Frame (`still`, the default at `low` Quality) or a plain
panel (`none`); `DefaultScreensOptions.mainMenu.backdrop`.
_Avoid_: Attract mode, menu background, splash

**Default Focus**:
The control a Screen focuses when it is pushed and when it becomes top again:
`ScreenDefinition.defaultFocus`, else the first `[data-toy-default-focus]`, else the first
focusable control.
_Avoid_: Autofocus, initial selection

**UI Sound**:
A short sound for a UI event (`move`, `confirm`, `back`, `open`, `close`) that `ui.sounds` emits and
the engine plays as the Style Preset's Audio Feel role (`feel.uiMove`, …) on the `ui` Bus.
_Avoid_: Click sound, menu SFX (as the general term)

**String Table**:
A `stringTable` Data Document holding one locale's messages by key (`*.strings.json`,
`data.strings-<locale>`), in the engine's ICU message subset.
_Avoid_: Translation file, language pack, locale file

**Pseudo-locale**:
The generated `qps` locale (`PSEUDO_LOCALE`) that tests text expansion: every `en` message about
40 % longer, with accented letters and brackets, built at load in dev and automation builds.
_Avoid_: Fake locale, test language

**Local Settings**:
The Player's persistent choices on one device (locale, quality, UI Theme pin, Binding overrides,
accessibility, Game values): one `settings` Data Document in `localStorage`, the Resource
`settings`. Since M06 a signed-in Account keeps a copy that wins at sign-in.
_Avoid_: Preferences, config, options (as the stored data)

**Console Command**:
A named command registered with `game.commands` (`spawn`, `teleport`, `setStyle`) and run from the
dev console or the Automation API (`runCommand`).
_Avoid_: Cheat, dev command, console function

**Dev Tools Panel**:
The F2 panel in dev and automation builds with toggles for pause and time scale, Quality and Style
Presets, physics debug, wireframe, locale, UI Theme and Glyph style.
_Avoid_: Debug menu, inspector (the editor's), debug overlay (the F3 panel)

**Negative Control**:
A visual regression case that is deliberately wrong (outlines off, soft shading) and must fail the
comparator, proving the comparator is sensitive enough.
_Avoid_: Failing test, inverse test

**Automation API**:
The JSON-only control surface of a Game (`game.automation`, and `window.__toyart` in dev and
automation builds) that tests, Playwright and AI agents use to step Ticks, read and set Components,
inject input and capture images. It loads from a lazy entry (`game.loadAutomation()`, M24).
_Avoid_: Debug API, test hooks, backdoor

**Edit Mode**:
The state where the in-game editor is active (toggled with F1): Ticks are held and the World shows
the Edit State ([ADR 0063](docs/adr/0063-edit-mode-edits-the-authored-level.md)).
_Avoid_: Editor mode, design mode, build mode

**Play Mode**:
The normal state where Ticks run and the editor's panels are hidden. A Test Run is Play Mode
started from the editor (`game.editor.mode` is `"play"`), with only the editor's play bar shown.
_Avoid_: Game mode, runtime mode

**Edit State**:
The World in Edit Mode: the current Level's authored document plus the unsaved edits, with the
Level Script not run and Ticks held. Only the Edit State is ever saved; the play state at the
moment of F1 is discarded.
_Avoid_: Edit world, scene

**Test Run**:
Playing from the Edit State inside the editor (F1 or Play): the Edit State is dumped, the Level
Script runs and Ticks run; stopping restores the Edit State exactly. Unsaved edits survive it.
_Avoid_: Play-in-editor, preview

**Editor Command**:
One undoable change made by the editor (`do`/`undo` on Entities addressed by Stable ID); a gizmo
or slider drag is one undo step.
_Avoid_: Action (that is input), operation

**Selection**:
The Stable IDs selected in the editor; the last one is the primary (inspector, gizmo pivot).
Entities without a Stable ID cannot be selected.
_Avoid_: Picked Entities, focus

**Gizmo**:
An on-screen handle for moving, rotating or scaling the Selection, drawn as SVG in the editor's
Overlay layer ([ADR 0064](docs/adr/0064-screen-space-gizmos-and-a-render-view-override.md)).
_Avoid_: Manipulator, transform widget

**View Override**:
A camera pose (perspective or orthographic) render draws, projects and picks through instead of
the Used Camera while it is set (`renderer.setViewOverride`); the editor camera is one. It is not
an Entity and is never saved.
_Avoid_: Editor camera Entity, debug camera

**Draft**:
Unsaved edits of a document stored locally by the editor (`localStorage`, every 30 s and on page
hide) and offered on the next Edit Mode; Drafts never reach the server.
_Avoid_: Autosave (as the stored thing), backup, local revision

**Editor Extension**:
A named bundle of panels, field editors, Gizmos, tools and palette commands a Game adds to the
editor (`defineEditorExtension`), loaded lazily from the Project Definition's
`editor.extensions`.
_Avoid_: Editor plugin (a Plugin is the ECS bundle), add-on

**Design Token**:
A `--toy-*` CSS custom property in one of three tiers: primitive (`--toy-p-*`, written by a theme
source), semantic (`--toy-color-*`, `--toy-space-*`, `--toy-text-*`, ...) and component
(`--toy-<part>-*`). Component CSS reads tokens only, never a literal colour.
_Avoid_: CSS variable (as the design concept), theme variable

**Studio Theme**:
The dark or light theme of the engine's own tools (editor, Dev Tools, Tool Dock, profiler,
console): dense and neutral with one accent, written as primitive Design Tokens on
`[data-toyart-studio]`. Player-facing UI takes its theme from the Style Preset (the UI Theme)
instead.
_Avoid_: Editor skin, dark mode (one of its variants)

**Workspace Layout**:
A named arrangement of editor panels in docks and Tab Groups (`level`, `terrain`, `debug` or
Game-defined through an Editor Extension). The Workspace State stores, per Project, the
arrangement the Game Developer made of each, and a reset restores the layout's definition.
_Avoid_: Perspective (a camera and controls choice), window layout

**Workspace State**:
The editor's per-Project `workspaceState` document in
`localStorage["toyart.<project>.editor.workspace"]`: the active Workspace Layout, the Game
Developer's arrangement of each layout, the Studio Theme variant, collapsed inspector sections and
the asset browser view. Versioned and migrated on read; an unreadable one is replaced by the
defaults (TAE9615).
_Avoid_: Editor layout (the M08 key it replaced), editor preferences

**Tab Group**:
A group of editor panels shown as tabs in one dock, with one active panel and a share of the
dock's length; tabs drag between groups and split them.
_Avoid_: Panel stack, tab bar (that is the strip of tabs), pane

**Engine Tool Panel**:
One of the engine's own dev tools as a panel (`HostToolPanel`: `devTools`, `network`, `profiler`,
`console`), mounted either in the editor's docks (Edit Mode) or in the Tool Dock, never both.
_Avoid_: Dev overlay, debug window, Dev Tools Panel (that is one of them)

**Tool Dock**:
The dock in the `dev` layer that hosts the Engine Tool Panels outside Edit Mode; its open panels and
width persist in `localStorage["toyart.<project>.tooldock"]`. In Edit Mode the same panels live in
the editor's docks.
_Avoid_: Debug window, dev overlay (the `dev` layer is the Overlay layer)

## Gameplay Kit and Game testing

**Gameplay Kit**:
The opt-in set of ready-made gameplay Components, Systems and Resources in `@toyart/engine/kit`
(`createKitPlugin`), one replaceable Plugin per feature; offline it applies its rules locally,
online the server decides them through built-in Game Actions.
_Avoid_: Kit (alone: a Kit is a set of Kit Pieces), gameplay framework, prefab library

**Interactable**:
An Entity a Player can use when near it (`interactable`); the nearest one in range shows a prompt
with the `interact` Glyph and emits `interacted` when used.
_Avoid_: Usable, trigger (a Trigger is a sensor collider), hotspot

**Collectible**:
An Entity picked up by touching it (`collectible`): coins, gems or an item, with magnet radius and
collect VFX/SFX; online the server confirms it with the `PickUp` Game Action.
_Avoid_: Pickup (alone), loot drop, coin

**Checkpoint**:
A sensor (`checkpoint`) that becomes the respawn point of a respawner Entity touching it.
_Avoid_: Save point (a Save is persisted state), spawn point

**Signal**:
A named boolean of the running Level (`signals` Resource), driven by switches, pressure plates,
timers and gates and read by `signalMover` or Game Systems; never persisted.
_Avoid_: Wire, channel, event (an event is a typed message), Preact signal

**Spawner**:
An Entity (`spawner`) that spawns Prefabs at points or in an area, with a cap on alive Entities, a
total and respawn timers; online the server decides its spawns.
_Avoid_: Generator (Generators are procedural), emitter, factory

**Wave**:
One step of a Spawner's `waves`: a count of Entities to spawn; the next Wave starts its delay once
every Entity of the current one is gone.
_Avoid_: Round, batch

**Flag**:
A named int32 value tracked by the server online (`flags` Resource): a **World Flag** belongs to
the Game World and persists with it, a **Player Flag** belongs to one Player and is in their Save.
Dialogue, World Transformation Events and Rule Handlers write Flags.
_Avoid_: Variable, quest state, switch (Signals are per Level and not persisted)

**Dialogue**:
A `dialogue` Data Document: a graph of **Dialogue Nodes** (a speaker and a String Table key) with
**Choices** whose conditions read Flags and whose effects write them; lines show as speech bubbles,
Choices on the `engine.kit.dialogue` Screen.
_Avoid_: Conversation, script, cutscene

**Walkable Data**:
The Critical Data of the Critical Generator `walkable@1`: a 0.5 m grid per Chunk marking cells an
NPC may walk on, from terrain slope, layout cells and placement proxies. One such grid is a
**Walkable Grid**.
_Avoid_: Navmesh, nav data, collision grid

**Nav Map**:
The set of Walkable Grids `findPath` searches (`NavMap`, the kit's `navMap` Resource): the kit
fills it from Walkable Data, and a hand-made Level may add its own grids.
_Avoid_: Navmesh, pathfinding graph

**Build Mode**:
The Player-facing placing and removing of Kit Pieces, Buildable Prefabs and terrain edits with a
ghost, snap and palette (`createBuildMode`); online every edit is a validated Game Action.
_Avoid_: Edit Mode (that is the editor), construction mode

**Buildable**:
A Prefab the Game registered for Build Mode on the server (`AddBuildable`), with a cost in items;
the server checks the cost, range and edit permission of each placement.
_Avoid_: Placeable, building block

**Hit-Stop**:
A short freeze of time (60 ms by default) when a hit lands, offline only; online the hit shows
through squash and camera trauma alone.
_Avoid_: Hit pause, freeze frame, slow motion

**Decal**:
A small image projected onto a surface (`decal`, `spawnDecal`), toon-lit, capped per Quality
Preset and faded oldest first; visual only.
_Avoid_: Sticker, sprite, Paper Cutout (that is a card in the scene)

**Default Screen**:
A ready-made Screen of `@toyart/engine/screens` (main menu, pause, settings, Room browser,
account) installed by `installDefaultScreens`; a Game Screen of the same name replaces it.
_Avoid_: Built-in menu, stock UI

**Test World**:
A headless Game for Game tests (`createTestWorld` in `@toyart/engine/testing`) that steps Ticks,
injects Actions per Local Player and captures events from the start.
_Avoid_: Mock world, test harness, fake game

**Room Fixture**:
The in-process Room of the NuGet package `ToyArtEngine.Testing` (`RoomFixture`) that runs a Game's
Rule Handlers and Critical Generators without networking.
_Avoid_: Test server, mock Room

**Starter Template**:
A `dotnet new` template that adds a playable starter to the base template:
`toyart-sidescroller`, `toyart-topdown` or `toyart-openworld`.
_Avoid_: Sample project, demo, boilerplate

**Example**:
One small runnable showcase of an engine feature in `apps/examples/`, one file under 300 lines with
a headless test.
_Avoid_: Sample, demo (the demo game is `apps/demo/`), tutorial

## Assets and distribution

**Asset**:
A file-backed piece of content (mesh, texture, sound, music, Level, Prefab, Recipe) in a Project.
_Avoid_: Resource (that is an ECS singleton), file, content item

**Asset ID**:
The stable identifier of an Asset that survives renames and moves: `<prefix>.<kebab-name>` with
the prefix of its type (`mesh.`, `texture.`, `audio.`, `level.`, `prefab.`, `anim.`, `data.`).
_Avoid_: Path, filename, GUID (as a name)

**Content Folder**:
A Project's `content/` folder: sources and their sidecars (`source/`), import output
(`imported/`), documents, generated schemas and the Asset Manifest.
_Avoid_: Assets folder, data folder, public folder

**Asset Manifest**:
The generated `assets.manifest.json` of a Content Folder (`deno task assets:import`): every Asset
ID with type, file, SHA-256 hash, size, dependencies, Asset Links, import settings and metadata.
_Avoid_: Asset list, index, catalog (the Engine Catalog is something else)

**Asset Sidecar**:
The committed `<file>.asset.json` next to a binary source that holds its Asset ID (written once on
first import), aliases and import settings, so the ID survives renames and edits.
_Avoid_: Meta file, `.meta`, import settings file

**Asset Link**:
A reference to an Asset that is checked but never preloaded (`dependency: false`), such as a Level
Portal's target Level.
_Avoid_: Soft dependency, weak reference

**Placeholder**:
The checker toy block render draws for a `model` whose Asset is unknown or failed, logging TAE7004
with the Asset ID and the Entity; also the stand-in Entity of a missing Prefab Instance.
_Avoid_: Fallback mesh, error mesh, missing texture

**Client Sync**:
The build step of a Game's `dotnet build` (from the `ToyArtEngine.Client` NuGet package) that copies
the engine's TS source into the Game's `client/.toyart/engine/` folder and rewrites the Managed
Imports of `client/deno.json`. It runs only when the Engine Stamp differs from the package version,
so a build without a version change touches no file
([ADR 0061](docs/adr/0061-client-sync-by-a-deno-script-with-managed-imports.md)).
_Avoid_: Vendoring, engine install, copy step

**Managed Imports**:
The entries of a Game's `client/deno.json` that Client Sync owns: every `@toyart/*` key and the
engine's npm pins (three.js, Rapier, MessagePack, Preact, Vite), plus `compilerOptions.jsx` and
`jsxImportSource`. Client Sync rewrites exactly these; every other key stays as the Game Developer
wrote it.
_Avoid_: Managed block, generated imports

**Engine Stamp**:
The file `client/.toyart/engine.stamp` holding the `ToyArtEngine.Client` package version of the
last successful Client Sync; written last, so a failed sync is retried on the next build.
_Avoid_: Version file, sync marker

## Releases and operations

**Admin API**:
The routes under `/api/admin/` of a Game server (status, metrics, Rooms, kicks, Server Notices,
Backups, Project Archives, the Audit Log, roles), open to an Account with the `admin` role or an
Admin API Key ([ADR 0112](docs/adr/0112-admin-surface-roles-keys-a-local-port-and-an-audit-log.md)).
_Avoid_: Admin panel (there is none yet), management API, backend

**Admin API Key**:
A named secret in `ToyArt:Admin:ApiKeys` that a script or metrics scraper sends in the
`X-ToyArt-Admin-Key` header to act as an admin; it appears in the Audit Log as `key:<name>`.
_Avoid_: Token (that is an Access Token), password, API token

**Admin Port**:
The local port in `ToyArt:Admin:Port` that alone serves the Admin API; bound to loopback, it keeps
admin routes unreachable from outside the machine.
_Avoid_: Management port, internal port

**Audit Log**:
The `audit_log` table recording who did which admin action or content change, when and from which
IP; read through `GET /api/admin/audit` and pruned after `ToyArt:Audit:RetentionDays`.
_Avoid_: Access log, history (a Project Document's Revisions are its history), event log

**Backup**:
A complete copy of a Game server's state: a snapshot of the database plus a `backup.json` manifest,
whose Asset bytes live in the shared, content-addressed `blobs/` folder that every Backup of the
same directory uses ([ADR 0113](docs/adr/0113-backups-are-database-snapshots-plus-shared-blob-copies.md)).
_Avoid_: Save (that is Player or Game World state), dump, snapshot (alone; a Snapshot is network state)

**Engine Version**:
The version of the ToyArtEngine release a client or server was built from (`ENGINE_VERSION` in
TypeScript, `EngineVersion.Current` in C#, the package version); the handshake requires client and
server to have the same one ([ADR 0111](docs/adr/0111-the-handshake-requires-the-same-engine-version.md)).
_Avoid_: Protocol version (checked separately), build number, Engine Stamp (Client Sync's record)

**LAN URL**:
An `http://<LAN address>:<port>` address the server logs at start when it listens on all
interfaces, for other devices on the same network to open.
_Avoid_: Local URL (that is `localhost`), host address

**Project Archive**:
A `.toyart.zip` of one Project's content (Project Documents at their current Revision, Asset
records, Asset bytes) that the Admin API exports from one server and imports into another
([ADR 0115](docs/adr/0115-project-archives-move-content-between-servers.md)).
_Avoid_: Backup (that is a whole server), export (alone), project dump

**Release**:
A tagged version of the five lockstep packages (`ToyArtEngine.Server`, `.Protocol`, `.Client`,
`.Templates`, `.Testing`), built and published by the release workflow from a `vX.Y.Z[-pre]` tag
([ADR 0110](docs/adr/0110-tag-triggered-releases-with-a-staging-feed.md)).
_Avoid_: Build, drop, deploy (that is putting a Game on a server)

**Restore**:
Filling a fresh Game server from a Backup at start (`ToyArt:Backups:RestoreFrom`), before
migrations; it never overwrites an existing database.
_Avoid_: Rollback, recovery (alone), import (that is a Project Archive)

**Server Notice**:
A short text the server operator sends to every Player, or to one Room, through the Admin API; the
engine shows it as a toast and Games can read it with `game.room.onNotice`.
_Avoid_: Broadcast (the route's name, not the message), announcement, system message, chat

**Staging Feed**:
The GitHub Packages NuGet feed every Release is published to first and smoke-tested from, before a
stable version goes to nuget.org.
_Avoid_: Preview feed, nightly feed, test feed

**Upgrade Page**:
The page `docs/upgrading/X.Y.Z.md` that a Release with breaking changes must have, saying what a
Game Developer changes to move to that version.
_Avoid_: Migration guide (data migrations run by themselves), release notes (that is `CHANGELOG.md`)

## Performance, platform and accessibility

**Budget File**:
`tools/perf/budgets.json`: the numbers every performance check reads (frame, load, memory and
bundle budgets, benchmark baselines, server limits). A budget lives only there.
_Avoid_: perf config, thresholds file

**First Playable Set**:
The resources a production build fetches before its first playable Frame (`firstPlayable`):
same-origin files, measured as gzip sizes of the `dist/` files, against the download budget in the
Budget File. Chunks a load never fetches (the editor, lazy generators) are not in it.
_Avoid_: Bundle size (that counts every chunk), initial download

**Calibrated Ratio**:
A benchmark's mean divided by the calibration benchmark's mean of the same run, so baselines
compare across machines. Benchmark baselines are Calibrated Ratios.
_Avoid_: normalized time

**Reference Hardware**:
The named desktop and mobile devices whose measurements the budgets are set against
(`docs/performance.md`).
_Avoid_: target device, test machine

**Capability Report**:
`game.platform.capabilities`: what the device and page offer (backend, WebGPU, timestamp queries,
touch and pointer, memory, fullscreen, orientation lock), complete before the first Frame.
_Avoid_: feature detection result, device info

**Frame Rate Cap**:
The highest rate at which the Frame loop works (`game.frameRate`): `auto` follows the display, and
power saving lowers it while paused, unfocused or idle in Edit Mode.
_Avoid_: fps limit, vsync setting

**Dynamic Resolution**:
The renderer scaling its resolution between 0.5 and the Player's `resolutionScale` to keep Frames
inside the frame budget (`renderer.dynamicResolution`).
_Avoid_: resolution scaling (the Player's fixed `resolutionScale` is a setting)

**Adaptive Quality**:
The renderer stepping the Quality Preset down when Dynamic Resolution sits at its floor, and up at
most once per Game when there is headroom, while `renderer.autoQuality` is on.
_Avoid_: auto quality monitor

**Pipeline Warm-up**:
The `warmingUp` loading phase: the renderer draws the loaded Level off-screen for `WARM_UP_FRAMES`
(3) Frames behind the loading Screen so that shader pipelines compile before the first visible
Frame; `renderer.stats.pipelinesSinceWarmUp` counts the ones compiled later.
_Avoid_: Shader precompile, prewarm (the M04 asset prewarm)

**Render Time**:
The renderer's own clock for wind, water, flicker and shader time (`renderer.time`); **frozen**
(`?frozen=<seconds>`) for deterministic captures, when it also holds Dynamic Resolution and
Adaptive Quality.
_Avoid_: Game time, Tick time (the simulation clock is separate)

**Device Loss Recovery**:
Rebuilding the renderer after the GPU device or WebGL context is lost, without a page reload
(`renderDeviceLost`, `renderDeviceRestored`).
_Avoid_: context restore (only one case of it)

**Animation LOD**:
Sampling far skinned models every second or fourth Frame and off-screen ones not at all; the Player
Character and Group Camera targets are always sampled.
_Avoid_: animation throttling

**Touch Layout**:
Where the Touch Controls of one Perspective sit and what they bind, from the engine defaults or a
Project Definition's `input.touchLayouts`, plus the Player's customisation in Local Settings.
_Avoid_: virtual gamepad layout

**Touch Control**:
One on-screen element of a Touch Layout: a stick, a button, a Look Zone or a Swipe Zone.
_Avoid_: virtual button (a stick or zone is a Touch Control too)

**Look Zone**:
The Touch Control region where a drag turns the camera, a pinch zooms and a tap emits
`touchTapped` (tap-to-interact).
_Avoid_: camera area

**Swipe Zone**:
The Touch Control region where a quick swipe presses `Touch.SwipeUp`, `SwipeDown`, `SwipeLeft` or
`SwipeRight` for one Frame.
_Avoid_: gesture area

**Target Assist**:
`game.targetAssist`: auto-facing and sticky aim toward the nearest **Assist Target** (an Entity
with `assistTarget`, or a Gameplay Kit enemy), on touch and wherever the Player turns Aim Assist on.
_Avoid_: aimbot, lock-on

**Signal Slot**:
A colour that carries gameplay meaning (danger, pickup, Player Colours, UI states); every Signal
Slot has a non-colour cue too and must stay distinguishable under each Colour Vision Mode.
_Avoid_: semantic colour

**Colour Vision Mode**:
The `accessibility.colorVision` setting (`off`, `protanopia`, `deuteranopia`, `tritanopia`) that
pushes the matching `colorVision.<mode>` Style Layer and Player Colour set.
_Avoid_: colour-blind mode, filter

**Text Scale**:
The UI text size factor 1–2 (`--toy-text-scale`).
_Avoid_: font size setting, zoom

**High Contrast**:
The setting that switches the UI Theme to its high-contrast token set and widens and darkens the
outlines of gameplay roles.
_Avoid_: contrast mode

**Assists**:
The accessibility settings that change how the Game plays for one Player: **Hold-to-Toggle**
(Toggle Actions latch on a press), **Game Speed** (offline Time scale), **Jump Assist** (longer
coyote time and jump buffer) and **Aim Assist** (Target Assist on every device).
_Avoid_: cheats, easy mode

**Toggle Action**:
A button Action the Game lists in `input.toggleActions`; with Hold-to-Toggle on, one press holds it
and the next releases it.
_Avoid_: sticky key, latch action

**Screen Flash**:
A full-screen colour overlay through `renderer.flash()`, always subject to the Flash Limiter.
_Avoid_: flashbang, white-out

**Flash Limiter**:
The rule that allows at most three Screen Flash onsets in any second; a refused request returns
false.
_Avoid_: flash throttle

**Luminance Guard**:
The renderer lowering the picture's lightness ceiling when the measured luminance changes too often
in one second, whatever caused it.
_Avoid_: photosensitivity filter

**Soak**:
A long run of a Game server with Soak Bots (and optionally a browser) that samples Tick times,
downstream bytes, memory and desync (`deno task soak`).
_Avoid_: load test, stress test

**Soak Bot**:
A headless client of a Soak that joins a Room and walks a path like a Player.
_Avoid_: fake player, dummy client

**Render Pass Report**:
Draw calls, triangles and materials per render pass (scene, outline, Impostor, grass, decal, ...)
and per shadow map in one Frame (`renderer.stats.passes`); the passes sum to the Frame's totals.
_Avoid_: draw breakdown, pass stats

**Long Frame**:
A worked Frame over 50 ms (`LONG_FRAME_MS`) after warm-up, with its attribution (a System, render,
a Work Queue or work outside the engine); `game.profiler.longFrames()` records them.
_Avoid_: hitch, jank, stutter

## Continuous integration

**CI gate**:
The last job of a CI run (ADR 0130): it waits for every other job and is the run's one verdict.
It fails when a job that is not advisory failed, was cancelled or timed out. It is the check a
branch rule requires.
_Avoid_: required checks (plural), green build

**CI Failure Report**:
What the CI gate writes: a job summary, plus `failures.json` in the `ci-failures` artifact. It
lists every failed job and every failed, flaky, quarantined or cut-off e2e test, each with the
command that reruns it, along with the Timing Budgets over their limit and the new visual cases.
_Avoid_: test report, CI log

**Timing Budget**:
A wall-clock limit in an e2e test, in ms (a load time, a latency, beat lateness, a long task),
checked with `checkTimingBudget`. Every CI run records it and never fails on it (ADR 0136);
only `TOYART_E2E_TIMING=enforce` fails an exceeded one. Counts (draw calls, programs, live heap,
bundle bytes) are not Timing Budgets: they gate every run.
_Avoid_: perf assert, time limit

**Flaky test**:
An e2e test that failed and then passed on its one isolated retry in the same shard. It does not
fail the shard; the CI Failure Report lists it.
_Avoid_: intermittent, random failure

**Quarantine List**:
`apps/sandbox/e2e/quarantine.json`: known-flaky e2e tests, each with a reason and a date. They
still run, and their failures are reported, not failed.
_Avoid_: skip list, ignore list

**New visual case**:
A QA-04 case with no Visual Baseline on the required backend key that captured the same twice and
passed its probes and budgets. It passes the run, and the Accept visual baselines workflow
commits its capture.
_Avoid_: missing baseline (a local, unrequired key)

**Shard Path Table**:
The rules in `apps/sandbox/e2e/ci_paths.ts` that map the paths a pull request changes to the e2e
shards it runs; a path no rule and no e2e import covers runs every shard. On a pull request the
selection keeps only the smoke tier.
_Avoid_: path filter, changed-files map

**Smoke tier**:
The e2e shards with `tier: "pr"` in `apps/sandbox/e2e/ci_shards.ts`, the only ones a pull request
runs (ADR 0136): the sandbox's first Frame, Rooms, five visual cases, the editor and the demo.
Every other shard is in the full tier, which pushes to `main`, the nightly run and dispatches run.
_Avoid_: quick tests, PR shards

**Timing History**:
The nightly record of Timing Budgets, shard durations and benchmark ratios, kept for 90 nights in
the `timing-history` artifact with medians and drift flags.
_Avoid_: perf history, trend log

## Flagged ambiguities (resolved)

- **"World"** means the ECS container only. A place Players inhabit is a **Game World**.
- **"Player"** is the person; the Entity their Actions drive is the **Player Character**.
- **"Active camera"**: `camera.active` marks a candidate; the camera actually rendered is the
  **Used Camera**.
- **"Scene"** is only the derived three.js render graph. Authored content is a **Level** or **Game World**.
- **"Action"** is input. A server-validated request is a **Game Action**.
- **"Preset"** alone is ambiguous: say **Style Preset**, **Quality Preset**, **Binding Preset**, or use
  **Recipe** for procedural parameters.
- **"Snapshot"** is network state at a Tick; persisted state is a **Save**.
- **"Ownership"** (who simulates) is not **Authority** (who decides); the server always has final Authority.
- **"Host"** is only the Room member who may start a Level change. The server process is the Game
  server; whoever simulates an Entity is its **Owner** (a **Delegate** when assigned by RTT).
- **"Session"** means only a sign-in (a Refresh Token family). Use **Room** for a running Level
  instance and **Account** for identity.
- **"Version"** of a document: `formatVersion` is its **Format Version**; a stored state of a
  Project Document is a **Revision**.
- **"Signal"** is a Gameplay Kit Signal (a per-Level boolean). The editor's reactive values are
  Preact signals; a Bound Value is UI state.
- **"Flag"** is a Gameplay Kit Flag (a server-tracked integer). A Level setting such as
  `settings.openWorld` is a setting, not a Flag.
- **"Behavior"** uses American spelling in code and docs.
- **"ID"** alone is ambiguous: say **Asset ID** (content), **Stable ID** (persistent Entity identity)
  or EntityId (the in-memory number).
- **"Overrides"**: a per-instance Prefab patch is a **Prefab Override**; Style Preset `overrides`
  patch style values; a Player's or editor's change to generated content is an **Edit Layer**.
- **"Binding"** is input (a control mapped to an Action or Axis). A selector over game state that
  UI follows is a **Bound Value**.
- **"Screen"** is an entry of the Screen Stack. The **Loading Screen** is not a Screen, and a
  physical display is a viewport or display.
- **"Device"**: UI and Glyphs follow the **Active Device** (Frame-current); Tick code reads the
  **Tick Device**.
- **"Theme"** alone is ambiguous: the CSS variables are the **UI Theme**; the art style is a
  **Style Preset**.
- **"Settings"** stored per device are **Local Settings**; Quality Presets and Style Presets are
  not settings, though Local Settings may store the Player's choice of one.

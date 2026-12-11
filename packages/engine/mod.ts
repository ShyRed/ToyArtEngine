/**
 * @toyart/engine: the umbrella package a Game imports. Game code imports nothing else.
 *
 * Exposes {@link createGame} and {@link defineLevel} and re-exports the curated public API of the
 * other engine packages. Augment the type maps (`ComponentTypes`, `ResourceTypes`, `EventTypes`) on
 * `@toyart/core`, the module that declares them:
 *
 * ```ts
 * declare module "@toyart/core" {
 *   interface ComponentTypes {
 *     mover: ComponentData<typeof Mover>;
 *   }
 * }
 * ```
 *
 * Augmenting them on `@toyart/engine` works on its own, but next to the gameplay kit's
 * augmentations of `@toyart/core` (`@toyart/engine/kit`) TypeScript can drop the kit's (M16
 * contract §19.3). `InputActions` may stay on `@toyart/engine`.
 *
 * `@toyart/editor` is never imported statically; it is loaded with a dynamic `import()`, and the
 * static import graph of this module never contains three.js.
 *
 * The binding API contract is docs/architecture/m01-runtime-api.md §8, with the M02 additions
 * (physics, Character Controllers, camera rigs, input feel, Level requests, replay) in
 * docs/architecture/m02-runtime-api.md §10, the M03 additions (Style System, Quality Presets,
 * feel, Generators) in docs/architecture/m03-runtime-api.md §12.7 and the M04 additions (Projects,
 * Asset registry, Data Documents, Levels and Prefabs as documents, Stable IDs, Chunk Keys,
 * skeletal animation, the engine catalog) in docs/architecture/m04-runtime-api.md §14.4. The Vite
 * content plugin is the separate subpath `@toyart/engine/vite`, never part of this module.
 *
 * @example
 * ```ts
 * import { createGame } from "@toyart/engine";
 *
 * const game = createGame({ container: "#game", perspective: "topDown", style: "diorama" });
 * await game.start();
 * ```
 *
 * @module
 */

// engine
export { createGame } from "./src/create_game.ts";
export type { BrowserGame, Game, GameState, HeadlessGame } from "./src/game.ts";
export type {
  BrowserGameOptions,
  HeadlessGameOptions,
  RealtimeClientSeams,
} from "./src/game_options.ts";
export type { AutomationState, CaptureResult, ToyArtAutomation } from "./src/automation.ts";
export { engineInfo } from "./src/package_info.ts";
export { ENGINE_VERSION } from "./src/engine_version.g.ts";
export { PlayerInput } from "./src/player_input.ts";
export { CameraZone } from "./src/glue/camera_zones.ts";
// local co-op (M20 §9, §12)
export type {
  DeviceLostPolicy,
  LocalPlayersOptions,
} from "./src/local_coop/local_players_options.ts";
export type { LocalPlayersApi } from "./src/local_coop/local_players_api.ts";
export type {
  LocalPlayerAutomationDevice,
  LocalPlayerAutomationEntry,
  LocalPlayersAutomation,
} from "./src/local_coop/automation_local.ts";
export { respawnNearGroup } from "./src/local_coop/respawn_near_group.ts";
export {
  localPlayerCharacter,
  localPlayerCharacters,
} from "./src/local_coop/local_player_characters.ts";
export type { ReplayOptions, ReplayResult } from "./src/replay.ts";
export { replayRecording } from "./src/replay.ts";
export type { EngineCatalogDocument, EngineCatalogOptions } from "./src/catalog/engine_catalog.ts";
export type { ErrorCatalog } from "./src/catalog/error_catalogs.ts";
export type { WorldAutomation } from "./src/automation_world.ts";
export type {
  EditorExtensionLike,
  ProjectDefinition,
  ProjectEditorOptions,
} from "./src/project.ts";
// editor (M08 §3): the policy, game.editor and its automation; the editor itself loads lazily.
export type { EditorPolicy } from "./src/editor/editor_policy.ts";
export type { EditorControl, EditorMode } from "./src/editor/editor_control.ts";
export type { EditorTestState, KitBrushTestState } from "./src/editor/editor_loader.ts";
export type { EditorAutomation, EditorAutomationState } from "./src/automation_editor.ts";
export { buildEngineCatalog } from "./src/catalog/engine_catalog.ts";
export { defineProject, projectContentUrl } from "./src/project.ts";

// core: everything in §3.13 except createSimulation and corePlugin, plus the M02 §3 additions
export type {
  AnySystemDefinition,
  BehaviorDefinition,
  BooleanField,
  ColorField,
  ColorRef,
  ComponentData,
  ComponentDefinition,
  ComponentName,
  ComponentTypes,
  DebugDraw,
  DeepPartial,
  Entity,
  EntityField,
  EntityId,
  EntityWith,
  EnumField,
  ErrorCode,
  ErrorTemplate,
  EventBus,
  EventData,
  EventDefinition,
  EventName,
  EventReader,
  EventTypes,
  FieldData,
  FieldDef,
  Fields,
  FieldsData,
  FloatingOrigin,
  FramePhase,
  FrameReport,
  FrameTime,
  HashWorldOptions,
  Hex,
  HexField,
  IntegerField,
  ListField,
  LiteralField,
  Logger,
  LogLevel,
  LogRecord,
  NumberField,
  ObjectField,
  OptionalField,
  PackageInfo,
  Perspective,
  PerspectiveState,
  Phase,
  Plugin,
  PluginContext,
  Quat,
  QuatField,
  Query,
  QuerySpec,
  QuerySpecs,
  RangeField,
  RecordField,
  RegisteredComponent,
  RegisteredSystem,
  RegistryView,
  ResourceData,
  ResourceDefinition,
  ResourceName,
  ResourceTypes,
  Seed,
  SeedPart,
  Simulation,
  SimulationOptions,
  SpawnData,
  SpringParams,
  StringField,
  SystemContext,
  SystemDefinition,
  SystemErrorPolicy,
  SystemEvents,
  SystemFunction,
  TickField,
  TickPhase,
  TickTime,
  TimeControl,
  Unit,
  Unsubscribe,
  ValidationProblem,
  VariantField,
  Vec2,
  Vec2Field,
  Vec3,
  Vec3Field,
  World,
} from "@toyart/core";
export {
  addLogSink,
  assertNever,
  captureLogs,
  clamp,
  copyData,
  coreErrors,
  coreInfo,
  createData,
  damp,
  defineBehavior,
  defineComponent,
  defineErrors,
  defineEvent,
  definePlugin,
  defineResource,
  defineSystem,
  degToRad,
  deriveSeed,
  didYouMean,
  equalsData,
  errorTemplate,
  field,
  formatDidYouMean,
  fromOriginRelative,
  getLogger,
  hashWorld,
  Hidden,
  inverseLerp,
  isToyArtError,
  lerp,
  mergeData,
  murmur3,
  Name,
  Parent,
  PERSPECTIVES,
  PHASES,
  quat,
  radToDeg,
  remap,
  SeededRandom,
  setLogLevel,
  springStep,
  timer,
  toOriginRelative,
  ToyArtError,
  Transform,
  validateData,
  vec2,
  vec3,
  wrapAngle,
} from "@toyart/core";
// easing moved to core in M03 (§2.1); one export each, unchanged names
export type { EaseName } from "@toyart/core";
export { ease, EASE_NAMES } from "@toyart/core";

// style
export type {
  AnimationFeel,
  DetailRecipeId,
  FogStyle,
  MaterialFamilyId,
  PaletteKey,
  ParallaxStyle,
  SkyStyle,
  StyleBlendSpec,
  StyleCheckIssue,
  StyleColor,
  StyleLayer,
  StyleLayerInfo,
  StyleLayerOptions,
  StyleOverride,
  StylePalette,
  StylePreset,
  StylePresetId,
  StyleRegistry,
  StyleSpec,
  StyleState,
  StyleTransition,
  StyleTransitionOptions,
} from "@toyart/style";
export {
  checkStylePreset,
  completeStylePreset,
  dioramaPreset,
  FAMILY_DETAIL_RECIPE,
  MATERIAL_FAMILIES,
  resolveColor,
  resolveStyleColor,
  resolveStyleSpec,
  SHARED_PALETTE_SLOTS,
  SHIPPED_PALETTES,
  storybookPreset,
  STYLE_LAYOUT,
  StyleAnchor,
  styleChannel,
  styleInfo,
  StyleOverrideComponent,
  StyleTransitionFinished,
  StyleZone,
  validateStylePreset,
} from "@toyart/style";

// input
export type {
  ActionName,
  AxisName,
  AxisValue,
  Binding,
  GameInput,
  HapticPattern,
  HapticPreset,
  Haptics,
  InjectOptions,
  Input,
  InputActions,
  InputAxes,
  InputDevice,
  InputOptions,
  InputRecording,
  KeyCode,
} from "@toyart/input";
export {
  defaultInputOptions,
  HAPTIC_PRESETS,
  INPUT_RECORDING_FORMAT,
  inputInfo,
  parseInputRecording,
} from "@toyart/input";
// input additions (M05 §8)
export type {
  BindingConflict,
  BindingContextDefinition,
  BindingContexts,
  BindingDeviceKind,
  BindingPreset,
  BindingsControl,
  BindingTarget,
  RebindOptions,
  RebindResult,
} from "@toyart/input";
// Render's CaptureOptions (capturePixels) owns the plain name (M05 §16.5 implementation note).
export type { CaptureOptions as ControlCaptureOptions } from "@toyart/input";
export {
  BINDING_PRESETS,
  bindingDevice,
  formatBinding,
  isEditableTarget,
  isTextEntryTarget,
  parseBindingString,
} from "@toyart/input";
// input additions (M20 §3, §4.5, §6, §7: Local Players, their events, rumble per slot, recordings v2)
export type {
  GamepadLike,
  HapticPlayOptions,
  InputRecordingExpect,
  InputRecordingStream,
  LocalPlayer,
  LocalPlayerDevice,
  LocalPlayerDeviceLostEvent,
  LocalPlayerDeviceRestoredEvent,
  LocalPlayerJoinedEvent,
  LocalPlayerLeftEvent,
  LocalPlayers,
  LocalPlayerSlot,
  LocalPlayerState,
} from "@toyart/input";
export { LOCAL_PLAYER_MAX } from "@toyart/input";

// animation
export type {
  CutoutAction,
  NumericPath,
  SquashKind,
  TweenData,
  TweenOptions,
  TweenTarget,
} from "@toyart/animation";
export {
  animationInfo,
  cancelTweens,
  CutoutMotion,
  FEEL_COMPONENT_NAMES,
  FeelPose,
  FollowThrough,
  IdleMotion,
  Jiggle,
  Lean,
  playCutout,
  Squash,
  squash,
  ToyLocomotion,
  tween,
  TweenFinished,
  Tweens,
  tweenSequence,
} from "@toyart/animation";

// physics: everything in M02 §4.10 except createPhysicsPlugin and physicsErrors
export type {
  CollisionLayer,
  CollisionLayers,
  ExplodeOptions,
  JumpPhysics,
  PhysicsOptions,
  PhysicsStats,
  PhysicsWorld,
  QueryOptions,
  QueryShape,
  RaycastHit,
  ShapeCastHit,
  TeleportOptions,
} from "@toyart/physics";
export {
  applyImpulse,
  applyKnockback,
  CHARACTER_DEFAULTS,
  CharacterController,
  CharacterIntent,
  CharacterJumped,
  CharacterLanded,
  CharacterState,
  Collider,
  ContactEnded,
  ContactImpact,
  ContactStarted,
  DEFAULT_COLLISION_LAYERS,
  DEFAULT_IGNORED_LAYER_PAIRS,
  defaultPhysicsOptions,
  explode,
  Joint,
  jumpPhysics,
  launchSpeedFor,
  physicsInfo,
  PlatformPath,
  RigidBody,
  samplePlatformPath,
  teleport,
  TriggerEntered,
  TriggerExited,
} from "@toyart/physics";

// render
export type {
  CameraRigName,
  CapturedPixels,
  CaptureOptions,
  FollowSettings,
  ParticlePreset,
  ParticlePresetName,
  QualityLevel,
  QualitySettings,
  ReadabilityRole,
  RenderEffects,
  Renderer,
  RendererPreference,
  RenderStats,
  ScreenRect,
} from "@toyart/render";
export {
  Camera,
  CAMERA_RIG_DEFAULTS,
  emitParticles,
  FeltTufts,
  Light,
  Mesh,
  PaperCutout,
  ParallaxLayer,
  PARTICLE_PRESET_NAMES,
  PARTICLE_PRESETS,
  ParticleBurst,
  ParticleEmitter,
  QUALITY_LEVELS,
  qualitySettings,
  Readability,
  renderInfo,
  resolveCameraRig,
  resolveFollowSettings,
  selectUsedCamera,
  usedCameraYawDeg,
} from "@toyart/render";
// render additions (M20 §8: the Group Camera)
export type {
  GroupFraming,
  GroupFramingSettings,
  GroupFramingState,
  GroupFramingTarget,
  GroupFramingView,
} from "@toyart/render";
export {
  createGroupFraming,
  frameGroup,
  frameHalfExtents,
  GROUP_CAMERA_DEFAULTS,
  GroupCamera,
  GroupCameraTarget,
} from "@toyart/render";

// procgen (M03 §5; M11 §6–§10: Recipes, Generator Presets, the Generation Pool, generated meshes,
// Kit Pieces): the startup API and every type. The generation code itself (the shipped Generators,
// `MeshBuilder`, `runRecipe`, `resolveRecipe`, `SHIPPED_RECIPES`, `autoTile`, ...) is
// `@toyart/procgen/generators`, loaded on demand so it stays out of a Game's eager chunks (M11 §2,
// §16.1). A Game's own generation worker imports `serveGenerationWorker` from
// `@toyart/procgen/worker` directly (a worker module must not pull in the engine).
export type {
  AvoidShape,
  GeneratedMesh,
  GenerationJob,
  GenerationPool,
  GenerationPoolHandle,
  GenerationResult,
  Generator,
  GeneratorRegistry,
  InstanceBatch,
  InstanceTint,
  KitPieceKind,
  KitTiling,
  MeshBounds,
  MeshData,
  MeshSocket,
  RecipeDocument,
  RecipeInput,
  RecipeLibrary,
  RecipeOrigin,
  RecipeOutput,
  RecipePlacement,
  RecipeStep,
  RecipeSummary,
  ResolvedRecipe,
  ScatterPoints,
  VariationOptions,
} from "@toyart/procgen";
export {
  chunkSeed,
  createRecipeLibrary,
  defineGenerator,
  generationPoolOf,
  generatorSeed,
  generatorsLoaded,
  KIT_PIECE_KINDS,
  loadGenerators,
  objectSeed,
  recipesOf,
} from "@toyart/procgen";
export type {
  GameRecipeRunOptions,
  GenerationFacade,
  GenerationStats,
} from "./src/generation/generation_facade.ts";
export type { GenerationAutomation } from "./src/automation_generation.ts";

// Toy Figure portraits (M22 §15.2): game.figures
export type { GameFigures } from "./src/figures/game_figures.ts";
export { PORTRAIT_SIZE_PX } from "./src/figures/game_figures.ts";

// Critical Data on the client (M12 §13): game.critical, the editor's working-setting seam and
// automation types
export type {
  CriticalPreviewResult,
  CriticalSpawnPoint,
  CriticalStats,
  CriticalWalkable,
  GameCriticalFacade,
} from "./src/critical/critical_facade.ts";
export type { LevelRecipeSettingData } from "./src/critical/critical_runtime.ts";

// Open Worlds on the client (M13 §8): game.openWorld and the streamedChunk Component
export type {
  GameActionOutcome,
  GameOpenWorldFacade,
  KitPieceEditInput,
  OpenWorldChunkData,
  OpenWorldChunkInfo,
  OpenWorldStats,
  TerrainBrushInput,
} from "./src/open_world/open_world_types.ts";
export { StreamedChunk } from "./src/open_world/streamed_chunk.ts";
export { CRITICAL_HOLD_TIMEOUT_MS } from "./src/critical/critical_runtime.ts";
export type {
  CriticalAutomation,
  CriticalColliderSummary,
  CriticalSummary,
} from "./src/automation_critical.ts";

// world (M04 §14.4)
export type {
  ChunkKey,
  DumpWorldOptions,
  EntityDocument,
  EntityRef,
  LevelContext,
  LevelControl,
  LevelDefinition,
  LevelDiff,
  LevelDocument,
  LevelPhase,
  LevelRequestOptions,
  LevelSaveOptions,
  LevelScript,
  LevelScripts,
  LevelSettings,
  LevelSource,
  LevelTransition,
  MutableChunkKey,
  PrefabDocument,
  PrefabLibrary,
  ResolvedEntry,
  ResolvedPrefab,
  SerializedEntities,
  SerializeEntitiesOptions,
  SpawnEntityDocumentsOptions,
  SpawnPrefabOptions,
  WorldDumpDocument,
} from "@toyart/world";
export {
  AtSpawnPoint,
  CHUNK_KEY_LIMIT,
  CHUNK_SIZE_M,
  chunkCenter,
  chunkContains,
  chunkDistance,
  chunkKeyFromId,
  chunkKeyId,
  chunkKeyOf,
  chunkKeysEqual,
  chunkKeyToString,
  chunkNeighborhood,
  chunkOrigin,
  defineLevel,
  dumpWorld,
  findSpawnPoint,
  levelChunkKey,
  levelDocumentFromWorld,
  levelFormat,
  LevelPortal,
  loadWorldDump,
  parseChunkKey,
  Persistence,
  placeAtSpawnPoint,
  prefabFormat,
  PrefabInstance,
  serializeEntities,
  spawnEntityDocuments,
  SpawnPoint,
  spawnPrefab,
  worldDumpFormat,
  worldErrors,
  worldInfo,
} from "@toyart/world";

// assets (M04 §14.4; fileAssetSource stays in @toyart/assets: Deno only)
export type {
  AssetBudgets,
  AssetChange,
  AssetGroup,
  AssetHandle,
  AssetId,
  AssetLoadContext,
  AssetLoader,
  AssetLoadResult,
  AssetManifestDocument,
  AssetManifestEntry,
  AssetManifestView,
  AssetOptions,
  AssetRegistry,
  AssetSidecarDocument,
  AssetSource,
  AssetStats,
  AssetStatus,
  AssetType,
  ContentChange,
  DocumentEnvelope,
  DocumentFormat,
  DocumentFormatRegistry,
  DocumentLimits,
  DocumentMigration,
  LoadProgress,
  MeshImportSettings,
  MeshMeta,
  MigrationResult,
  NormalizeOptions,
  TextureImportSettings,
  TextureMeta,
} from "@toyart/assets";
export {
  asset,
  ASSET_ID_PREFIX,
  ASSET_TYPES,
  assetsErrors,
  assetSidecarFormat,
  assetsInfo,
  assetTypeOf,
  compareDocumentKeys,
  CONTENT_CHANGED_EVENT,
  decodeDocumentBinary,
  DEFAULT_DOCUMENT_LIMITS,
  defineDocumentFormat,
  encodeDocumentBinary,
  formatDocument,
  httpAssetSource,
  isAssetId,
  loadDocument,
  migrateDocument,
} from "@toyart/assets";

// core additions (M04 §4; TimeControl.hold/holds are members of the existing TimeControl type)
export type {
  ComponentMigration,
  DocumentPurpose,
  MigrationMode,
  MigrationPaths,
  StableIds,
} from "@toyart/core";
export {
  checkNoDroppedLeaves,
  ENTRY_ID_PATTERN,
  isStableId,
  leafPaths,
  STABLE_ID_PATTERN,
  Uid,
} from "@toyart/core";

// animation additions (M04 §13)
export type {
  AnimationGraphDocument,
  Blend1dPoint,
  Blend2dPoint,
  GraphBlink,
  GraphEvent,
  GraphLayer,
  GraphParam,
  GraphState,
  GraphTransition,
} from "@toyart/animation";
export {
  AnimationEvent,
  animationGraphFormat,
  Animator,
  AnimatorPose,
  blend1dWeights,
  blend2dWeights,
  blendPointRate,
  fireAnimatorTrigger,
  resetAnimator,
  setAnimatorParam,
} from "@toyart/animation";

// render additions (M04 §12)
export { Model } from "@toyart/render";

// audio (M14 §16): `game.audio`'s types, the audio Components, Sound References and the SFX
// Preset types. The audio runtime itself (`@toyart/audio/runtime`) loads on demand.
export type {
  AudioApi,
  AudioOptions,
  AudioState,
  AudioStats,
  BusControl,
  BusName,
  CaptionCue,
  DuckRule,
  MidiPlayOptions,
  MixerApi,
  MixSnapshot,
  MusicApi,
  MusicBeatEvent,
  MusicClockApi,
  MusicLayerInfo,
  MusicPlayOptions,
  MusicScoreOptions,
  MusicSectionEvent,
  MusicStats,
  MusicStyleOptions,
  MusicTime,
  MusicZoneKind,
  PlayBusName,
  PlayOptions,
  SfxApi,
  SoundId,
  SoundRef,
  Surface,
  SynthApi,
} from "@toyart/audio";
export {
  AmbienceZone,
  AudioListener,
  AudioSource,
  BUS_NAMES,
  ImpactSound,
  isSoundRef,
  MUSIC_TIME_RESOURCE,
  MusicBeat,
  MusicSectionChanged,
  MusicZone,
  parseSoundRef,
  PLAY_BUS_NAMES,
  ReverbZone,
  SURFACES,
} from "@toyart/audio";
export type { SfxLayer, SfxPreset, SfxVariation } from "@toyart/procgen";
// music (M15 §9, §11): Music Scores, Styles and Toy Instruments are data types; the sequencer
// (`@toyart/procgen/music`) loads with the audio runtime.
export type {
  DrumPiece,
  DrumToyInstrument,
  MusicLayerName,
  MusicLayerSpec,
  MusicNote,
  MusicScore,
  MusicSectionSpec,
  MusicSong,
  MusicStyle,
  MusicTempoChange,
  PitchedToyInstrument,
  SongOverrides,
  ToyInstrument,
} from "@toyart/procgen";
export type {
  AudioAutomation,
  AudioPlayRecord,
  AutomationPlayOptions,
  RenderPresetResult,
} from "./src/audio/automation_audio.ts";
export type { MusicAutomation, MusicAutomationState } from "./src/audio/automation_music.ts";
export type { BeatLogEntry, MusicChangeEntry, MusicNoteEntry } from "./src/audio/music_records.ts";

// The per-package *Info re-exports stay until the packages they describe have real APIs.
export { audioInfo } from "@toyart/audio";
export { netInfo } from "@toyart/net";
export { procgenInfo } from "@toyart/procgen";

// net: the Game server client (M06 §13.4); Game code reaches it through game.net.
export type {
  AccountInfo,
  AccountSettingsApi,
  NetAuth,
  NetClient,
  NetHttp,
  NetResponse,
} from "@toyart/net";
export { createNetClient } from "@toyart/net";
export type { AccountOptions } from "./src/game_options.ts";
export type { NetAuthArgs, NetAuthMethod, NetAutomation } from "./src/automation_net.ts";
export type { NetStatus } from "./src/net/net_glue.ts";

// net, M09 §11: game.room, the multiplayer options, replication and the realtime client's types.
export type { GameRoom, ServerNotice } from "./src/net/game_room.ts";
// M10 §13: the Room extras, Game Actions and data tables.
export type {
  GameRoomExtras,
  InventoryView,
  LevelFlowState,
  LocalPlayerOptions,
} from "./src/net/room_extras.ts";
export type { GameActions, GameTables } from "./src/net/game_actions.ts";
export type { RoomAuthorityAutomation } from "./src/automation_room_authority.ts";
export { ENGINE_STRINGS } from "./src/net/engine_strings.ts";
export { type TableDocument, tableFormat } from "./src/net/table_format.ts";
// M10 §12: Game protocol descriptors, Game errors, ownership and the built-in actions and events,
// so Game code imports only the engine.
export type {
  ChangeLevelRequest,
  DataTableDescriptor,
  EntityMessageDescriptor,
  GameActionDescriptor,
  GameErrorDef,
  GameErrorInfo,
  GameEventDescriptor,
  InventoryChangedEvent,
  InventorySlot,
  OwnershipOutcome,
  PayloadCodec,
  SavedEvent,
} from "@toyart/net";
export {
  ChangeLevel,
  EditPlaced,
  GameActionError,
  InventoryChanged,
  InventoryDiscard,
  InventoryMove,
  Networked,
  ownershipOf,
  Saved,
  SaveNow,
} from "@toyart/net";
// M16 §18.5: the protocol v6 built-in Game Actions, events, Entity message and Critical Data
// (descriptor objects and their payload types).
export type {
  BuildPlaceRequest,
  BuildPlaceResult,
  ChooseDialogueRequest,
  ChooseDialogueResult,
  DamageMessage,
  DefeatedEvent,
  FlagsChangedEvent,
  FlagValue,
  ItemPickedUpEvent,
  PickUpRequest,
  PickUpResult,
  WalkableData,
  WorldTransformationStartedEvent,
} from "@toyart/net";
export {
  BuildPlace,
  BuildRemove,
  ChooseDialogue,
  Damage,
  Defeat,
  Defeated,
  FlagsChanged,
  ItemPickedUp,
  PickUp,
  WalkableDataDescriptor,
  WorldTransformationStarted,
} from "@toyart/net";
export type {
  ConnectionScreenActions,
  ConnectionScreenKind,
  ConnectionScreenProps,
  ConnectionScreenRoom,
  EngineVersions,
  MultiplayerOptions,
} from "./src/net/realtime_options.ts";
export type { RoomAutomation, RoomAutomationState } from "./src/automation_room.ts";
export type {
  ClockSync,
  JoinedRoom,
  NetStats,
  NetTypeStats,
  NetworkSimulation,
  NetworkSimulationSettings,
  RealtimeClient,
  RealtimeEncoding,
  RealtimeStatus,
  RemoteSpawn,
  ReplicatedEntityInfo,
  ReplicationView,
  RoomInfo,
  WebSocketFactory,
  WebSocketLike,
  WelcomeInfo,
} from "@toyart/net";
export {
  DEFAULT_REMOTE_STRIP,
  DEFAULT_REPLICATED,
  NetEntity,
  NetRemote,
  NetTime,
  replicationOf,
} from "@toyart/net";

// ui (M05 §16.5)
export type {
  Anchor,
  AnchorOptions,
  BindOptions,
  Bound,
  ChoiceStepperOptions,
  CompiledMessage,
  DialogAction,
  DialogOptions,
  Equality,
  FocusGroup,
  FocusGroupOptions,
  GamepadGlyphStyle,
  GlyphDescription,
  GlyphSetDocument,
  HudWidget,
  HudWidgetOptions,
  LoadingProgress,
  LoadingScreenFactory,
  LoadingView,
  Localization,
  MessageArgs,
  MessageArgSelectors,
  OpenOnOptions,
  OverlayLayerName,
  OverlayPoint,
  OverlaySlotName,
  QuerySelector,
  ScreenDefinition,
  ScreenHandle,
  ScreenHost,
  ScreenStack,
  ScreenView,
  Selector,
  SpeechHandle,
  SpeechOptions,
  StringTableDocument,
  StringTableReport,
  TextTarget,
  ToastHandle,
  ToastOptions,
  UiCell,
  UiDocument,
  UiElement,
  UiGlyphs,
  UiNode,
  UiOptions,
  UiProjector,
  UiRuntime,
  UiSchedule,
  UiText,
  UiTheme,
  UiToasts,
} from "@toyart/ui";
export {
  choiceStepper,
  compareStringTables,
  compileMessage,
  defineScreen,
  glyphSetFormat,
  hudBar,
  hudCounter,
  hudHearts,
  hudMinimap,
  hudObjective,
  hudTimer,
  OVERLAY_SLOTS,
  resolveLocale,
  shallowEqual,
  stringTableFormat,
  themeVariables,
  UI_THEME_VARIABLES,
  uiInfo,
} from "@toyart/ui";
// ui additions (M20 §5, §10.1: Menu Owners and Player Colours)
export type { ScreenPushOptions } from "@toyart/ui";
export { LOCAL_PLAYER_COLORS, localPlayerColor, localPlayerColorVariable } from "@toyart/ui";
// ui additions (M16 §17.2: control widgets, tree-shaken unless imported)
export type {
  MenuListItem,
  MenuListOptions,
  SliderControlOptions,
  TabStripOptions,
  TabStripTab,
  ToggleControlOptions,
} from "@toyart/ui";
export { menuList, sliderControl, tabStrip, toggleControl } from "@toyart/ui";

// engine additions (M05 §16.5)
export type {
  ConsoleArg,
  ConsoleArgKind,
  ConsoleCommand,
  ConsoleCommands,
  ConsoleContext,
  ConsoleResult,
} from "./src/dev/console/console_commands.ts";
export type { SettingsDocument } from "./src/settings/settings_format.ts";
// DeepPartial is core's (exported above, same shape; M05 §16.5 implementation note).
export type {
  SettingsPatch,
  SettingsStorage,
  SettingsStore,
} from "./src/settings/settings_store.ts";
export type { SettingsOptions } from "./src/game_options.ts";
export type { UiAutomation, UiAutomationCall, UiSnapshot } from "./src/automation_ui.ts";
export type { PageLoadReport } from "./src/automation/page_load_report.ts";
export type { UiCaseScreen } from "./src/automation/ui_case_states.ts";
export { settingsFormat } from "./src/settings/settings_format.ts";
export { localSettingsStorage, memorySettingsStorage } from "./src/settings/settings_store.ts";

// M18 additions (§2.2): platform services, frame rate, profiling, touch, accessibility
export type {
  PlatformCapabilities,
  PlatformOptions,
  PlatformService,
} from "./src/platform/platform_service.ts";
export { PageVisibilityChanged } from "./src/platform/page_visibility_event.ts";
export type { FrameRateCap } from "./src/frame_rate/frame_rate_cap.ts";
export { FRAME_RATE_CAPS } from "./src/frame_rate/frame_rate_cap.ts";
export type { FrameRateControl, FrameRateState } from "./src/frame_rate/frame_rate_controller.ts";
export type { ProfileReport, ProfileStat, SystemTiming } from "@toyart/core";
export type { GameProfiler, GameProfileReport } from "./src/profiling/game_profiler.ts";
export type { LongFrame, LongFrameCause } from "@toyart/core";
export { LONG_FRAME_MS } from "@toyart/core";
export type { TargetAssist, TargetAssistOptions } from "./src/touch/target_assist.ts";
export { AssistTarget } from "./src/touch/assist_target_component.ts";
export { TouchTapped } from "./src/touch/touch_tapped_event.ts";
export type { PerfAutomationMember, PerfSnapshot } from "./src/automation_perf.ts";
export type {
  AnimationLodSettings,
  DynamicResolution,
  FlashStats,
  RenderAccessibility,
  ScreenFlashOptions,
} from "@toyart/render";
export { FLASH_LIMIT_PER_SECOND, RenderDeviceLost, RenderDeviceRestored } from "@toyart/render";
export type {
  TouchControlDefinition,
  TouchControlOverride,
  TouchLayoutDefinition,
  TouchLayoutSettings,
} from "@toyart/input";
export { DEFAULT_TOUCH_LAYOUTS } from "@toyart/input";
export type { ColorVisionMode } from "@toyart/style";
export { COLOR_VISION_MODES } from "@toyart/style";
export type { PhysicsAssists } from "@toyart/physics";

// M21 additions (§2.2): ultra Quality, Style v3 Lighting Moods, environment light, Texture Bakes,
// grass, Impostors, render time, Toy Figures and the generation load report.
export type { AntialiasMethod } from "@toyart/render";
export { AUTO_QUALITY_LEVELS } from "@toyart/render";
export type {
  EnvironmentStats,
  GrassStats,
  ImpostorStats,
  OwnerBatchStats,
  RenderEnvironment,
  RenderGrass,
  RenderImpostors,
  RenderTime,
  TextureBakes,
  TextureBakeStats,
} from "@toyart/render";
export {
  ContactShadow,
  ENVIRONMENT_MIN_INTERVAL_S,
  GRASS_MAX_BENDERS,
  GRASS_TILE_M,
  GrassBender,
  grassBendOffset,
  GrassField,
  IMPOSTOR_FADE_M,
  ShaftCard,
  WARM_UP_FRAMES,
} from "@toyart/render";
export type { EnvironmentLightStyle, LightingMood, ShaftStyle } from "@toyart/style";
export { expandMood, MOOD_SECTIONS } from "@toyart/style";
export type {
  BakeRecipeId,
  FaceExpression,
  GeneratedFigure,
  GenerationCache,
  MeshDetail,
  MeshDetailOptions,
  TextureBakeSpec,
  ToyFigureArchetype,
  ToyFigureSpec,
} from "@toyart/procgen";
export {
  BAKE_RECIPE_VERSIONS,
  BAKE_RECIPES,
  computeMeshDetail,
  FACE_EXPRESSIONS,
  FIGURE_PARTS,
  openGenerationCache,
  TOY_RIG_BONES,
} from "@toyart/procgen";
// M23 additions (§2.2): Impostor Variants and far shadow cascade caster sizes.
export {
  casterRadiusM,
  farCasterMinRadiusM,
  IMPOSTOR_VARIANTS_DEFAULT,
  impostorVariantSeed,
} from "@toyart/render";
export type { ToyFigureClipName } from "@toyart/animation";
export {
  retargetClip,
  TOY_FIGURE_CLIPS,
  TOY_FIGURE_GRAPH_ID,
  ToyFigureFace,
} from "@toyart/animation";
export { ToyFigure } from "./src/figures/toy_figure_component.ts";
export type { GenerationLoadReport } from "./src/generation/load_report.ts";

// M24 additions (§2.2): Work Queues and the settle signal (QA-24), the per-pass draw report
// (PERF-17).
export type {
  CountedQueue,
  PendingWork,
  SettleOptions,
  SettleReport,
  WorkQueue,
  WorkQueues,
} from "@toyart/core";
export { createCountedQueue } from "@toyart/core";
export type { RenderPassName, RenderPassReport, RenderPassStats } from "@toyart/render";
export { tagRenderPass } from "@toyart/render";

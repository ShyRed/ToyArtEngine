/**
 * Types for the part of `@dimforge/rapier3d-compat` 0.21 that the physics backend uses (M02
 * contract §2, §4–§6, §16.2), like render's `three_types.ts`.
 *
 * Hand-written and type-only on purpose: a single `import type` from the Rapier package would be a
 * static edge in engine's import graph (invariant P10, ADR 0028), so no physics file names the
 * package except the dynamic `import()` in `load_rapier.ts`, which casts the module to
 * {@link RapierModule}. Every member below was checked against the installed declarations in
 * `node_modules/@dimforge/rapier3d-compat/dist/*.d.ts`; add members here (with that check) rather
 * than casting at call sites.
 *
 * Coverage: World and stepping (§4.7, §4.11), bodies and colliders (§4.3, §4.4), interaction
 * groups and hooks (§4.2, §6.2), queries (§4.5), events (§4.8), the kinematic character
 * controller incl. computedCollision, castShape, filter predicates, autostep, snap and slope
 * settings (§5.3), joints (§6.3) and the debug view (§6.6).
 *
 * @module
 */

// ---------------------------------------------------------------------------------------------
// Math

/** Rapier `Vector` (f32 inside WASM). Structurally a core `Vec3`. */
export interface RapierVector {
  x: number;
  y: number;
  z: number;
}

/** Rapier `Rotation` (unit quaternion). Structurally a core `Quat`. */
export interface RapierRotation {
  x: number;
  y: number;
  z: number;
  w: number;
}

/** `InteractionGroups`: 16 membership bits (high half) and 16 filter bits (low half). */
export type InteractionGroups = number;
/** Handles are plain numbers; stale handles may resolve to new objects (never store them in Components). */
export type RigidBodyHandle = number;
/** Collider handle. */
export type ColliderHandle = number;
/** Impulse joint handle. */
export type ImpulseJointHandle = number;

// ---------------------------------------------------------------------------------------------
// Enums (numeric values copied from the 0.21 declarations)

/** `RigidBodyType`. */
export interface RigidBodyTypeEnum {
  readonly Dynamic: 0;
  readonly Fixed: 1;
  readonly KinematicPositionBased: 2;
  readonly KinematicVelocityBased: 3;
}
/** A `RigidBodyType` value. */
export type RigidBodyType = 0 | 1 | 2 | 3 | 4;

/** `ActiveEvents` flags. */
export interface ActiveEventsEnum {
  readonly NONE: 0;
  readonly COLLISION_EVENTS: 1;
  readonly CONTACT_FORCE_EVENTS: 2;
}

/** `ActiveHooks` flags. */
export interface ActiveHooksEnum {
  readonly NONE: 0;
  readonly FILTER_CONTACT_PAIRS: 1;
  readonly FILTER_INTERSECTION_PAIRS: 2;
}

/** `ActiveCollisionTypes` flags. */
export interface ActiveCollisionTypesEnum {
  readonly DYNAMIC_DYNAMIC: 1;
  readonly DYNAMIC_KINEMATIC: 12;
  readonly DYNAMIC_FIXED: 2;
  readonly KINEMATIC_KINEMATIC: 52224;
  readonly KINEMATIC_FIXED: 8704;
  readonly FIXED_FIXED: 32;
  readonly DEFAULT: 15;
  readonly ALL: 60943;
}

/** `SolverFlags`, returned by `PhysicsHooks.filterContactPair`. */
export interface SolverFlagsEnum {
  readonly EMPTY: 0;
  readonly COMPUTE_IMPULSE: 1;
}
/** A `SolverFlags` value. */
export type SolverFlags = 0 | 1;

/** `QueryFilterFlags`. */
export interface QueryFilterFlagsEnum {
  readonly EXCLUDE_FIXED: 1;
  readonly EXCLUDE_KINEMATIC: 2;
  readonly EXCLUDE_DYNAMIC: 4;
  readonly EXCLUDE_SENSORS: 8;
  readonly EXCLUDE_SOLIDS: 16;
  readonly ONLY_DYNAMIC: 3;
  readonly ONLY_KINEMATIC: 5;
  readonly ONLY_FIXED: 6;
}
/** A `QueryFilterFlags` combination. */
export type QueryFilterFlags = number;

/** `CoefficientCombineRule`. */
export interface CoefficientCombineRuleEnum {
  readonly Average: 0;
  readonly Min: 1;
  readonly Multiply: 2;
  readonly Max: 3;
}
/** A `CoefficientCombineRule` value. */
export type CoefficientCombineRule = 0 | 1 | 2 | 3;

/** `ShapeType` (the members the debug view and auto-fit read). */
export interface ShapeTypeEnum {
  readonly Ball: 0;
  readonly Cuboid: 1;
  readonly Capsule: 2;
  readonly TriMesh: 6;
  readonly HeightField: 7;
  readonly Compound: 8;
  readonly ConvexPolyhedron: 9;
  readonly Cylinder: 10;
  readonly Cone: 11;
  readonly RoundCuboid: 12;
}
/** A `ShapeType` value. */
export type ShapeType = number;

/** `MotorModel`. */
export interface MotorModelEnum {
  readonly AccelerationBased: 0;
  readonly ForceBased: 1;
}
/** A `MotorModel` value. */
export type MotorModel = 0 | 1;

/** `JointType`. */
export interface JointTypeEnum {
  readonly Revolute: 0;
  readonly Fixed: 1;
  readonly Prismatic: 2;
  readonly Spherical: 5;
}
/** A `JointType` value. */
export type JointType = number;

// ---------------------------------------------------------------------------------------------
// Shapes

/** `Shape` (abstract): query shapes and compound parts. */
export interface RapierShape {
  readonly type: ShapeType;
}

/** `Ball`: plain JS fields, converted at each query call, so one instance is reused per World. */
export interface BallShape extends RapierShape {
  radius: number;
}

/** `Cuboid` (half extents). */
export interface CuboidShape extends RapierShape {
  halfExtents: RapierVector;
}

/** `Capsule` along local Y (half height of the cylinder part, radius). */
export interface CapsuleShape extends RapierShape {
  halfHeight: number;
  radius: number;
}

// ---------------------------------------------------------------------------------------------
// Rigid bodies

/** `RigidBodyDesc`: built once per body from Component data (§4.3). Setters return the desc. */
export interface RigidBodyDesc {
  setTranslation(x: number, y: number, z: number): RigidBodyDesc;
  setRotation(rotation: RapierRotation): RigidBodyDesc;
  setGravityScale(scale: number): RigidBodyDesc;
  setAdditionalMass(mass: number): RigidBodyDesc;
  setLinvel(x: number, y: number, z: number): RigidBodyDesc;
  setAngvel(velocity: RapierVector): RigidBodyDesc;
  setLinearDamping(damping: number): RigidBodyDesc;
  setAngularDamping(damping: number): RigidBodyDesc;
  setCanSleep(canSleep: boolean): RigidBodyDesc;
  setSleeping(sleeping: boolean): RigidBodyDesc;
  setCcdEnabled(enabled: boolean): RigidBodyDesc;
  setDominanceGroup(group: number): RigidBodyDesc;
  enabledTranslations(x: boolean, y: boolean, z: boolean): RigidBodyDesc;
  enabledRotations(x: boolean, y: boolean, z: boolean): RigidBodyDesc;
  lockTranslations(): RigidBodyDesc;
  lockRotations(): RigidBodyDesc;
  setUserData(data?: unknown): RigidBodyDesc;
}

/** `RigidBody`. Every getter takes a reused `target` (no allocation, §15.4 rule 4). */
export interface RigidBody {
  readonly handle: RigidBodyHandle;
  isValid(): boolean;
  translation(target?: RapierVector): RapierVector;
  rotation(target?: RapierRotation): RapierRotation;
  nextTranslation(target?: RapierVector): RapierVector;
  nextRotation(target?: RapierRotation): RapierRotation;
  linvel(target?: RapierVector): RapierVector;
  angvel(target?: RapierVector): RapierVector;
  velocityAtPoint(point: RapierVector, target?: RapierVector): RapierVector;
  setTranslation(translation: RapierVector, wakeUp: boolean): void;
  setRotation(rotation: RapierRotation, wakeUp: boolean): void;
  setLinvel(velocity: RapierVector, wakeUp: boolean): void;
  setAngvel(velocity: RapierVector, wakeUp: boolean): void;
  setNextKinematicTranslation(translation: RapierVector): void;
  setNextKinematicRotation(rotation: RapierRotation): void;
  gravityScale(): number;
  setGravityScale(factor: number, wakeUp: boolean): void;
  linearDamping(): number;
  angularDamping(): number;
  setLinearDamping(factor: number): void;
  setAngularDamping(factor: number): void;
  dominanceGroup(): number;
  setDominanceGroup(group: number): void;
  enableCcd(enabled: boolean): void;
  isCcdEnabled(): boolean;
  mass(): number;
  setAdditionalMass(mass: number, wakeUp: boolean): void;
  recomputeMassPropertiesFromColliders(): void;
  applyImpulse(impulse: RapierVector, wakeUp: boolean): void;
  applyTorqueImpulse(torqueImpulse: RapierVector, wakeUp: boolean): void;
  resetForces(wakeUp: boolean): void;
  resetTorques(wakeUp: boolean): void;
  sleep(): void;
  wakeUp(): void;
  isSleeping(): boolean;
  isMoving(): boolean;
  isDynamic(): boolean;
  isKinematic(): boolean;
  isFixed(): boolean;
  bodyType(): RigidBodyType;
  setBodyType(type: RigidBodyType, wakeUp: boolean): void;
  setEnabledTranslations(x: boolean, y: boolean, z: boolean, wakeUp: boolean): void;
  setEnabledRotations(x: boolean, y: boolean, z: boolean, wakeUp: boolean): void;
  lockTranslations(locked: boolean, wakeUp: boolean): void;
  lockRotations(locked: boolean, wakeUp: boolean): void;
  numColliders(): number;
  collider(index: number): Collider;
  setEnabled(enabled: boolean): void;
  isEnabled(): boolean;
  userData?: unknown;
}

// ---------------------------------------------------------------------------------------------
// Colliders

/** `ColliderDesc`: built from `collider` data or the character capsule. Setters return the desc. */
export interface ColliderDesc {
  setTranslation(x: number, y: number, z: number): ColliderDesc;
  setRotation(rotation: RapierRotation): ColliderDesc;
  setSensor(sensor: boolean): ColliderDesc;
  setEnabled(enabled: boolean): ColliderDesc;
  setDensity(density: number): ColliderDesc;
  setMass(mass: number): ColliderDesc;
  setFriction(friction: number): ColliderDesc;
  setRestitution(restitution: number): ColliderDesc;
  setFrictionCombineRule(rule: CoefficientCombineRule): ColliderDesc;
  setRestitutionCombineRule(rule: CoefficientCombineRule): ColliderDesc;
  setCollisionGroups(groups: InteractionGroups): ColliderDesc;
  setSolverGroups(groups: InteractionGroups): ColliderDesc;
  setActiveHooks(hooks: number): ColliderDesc;
  setActiveEvents(events: number): ColliderDesc;
  setActiveCollisionTypes(types: number): ColliderDesc;
  setContactForceEventThreshold(threshold: number): ColliderDesc;
  setContactSkin(thickness: number): ColliderDesc;
}

/** `Collider`. */
export interface Collider {
  readonly handle: ColliderHandle;
  isValid(): boolean;
  readonly shape: RapierShape;
  shapeType(): ShapeType;
  translation(target?: RapierVector): RapierVector;
  rotation(target?: RapierRotation): RapierRotation;
  setTranslation(translation: RapierVector): void;
  setRotation(rotation: RapierRotation): void;
  setTranslationWrtParent(translation: RapierVector): void;
  setRotationWrtParent(rotation: RapierRotation): void;
  parent(): RigidBody | null;
  isSensor(): boolean;
  setSensor(isSensor: boolean): void;
  setShape(shape: RapierShape): void;
  setEnabled(enabled: boolean): void;
  isEnabled(): boolean;
  friction(): number;
  restitution(): number;
  density(): number;
  mass(): number;
  volume(): number;
  setFriction(friction: number): void;
  setRestitution(restitution: number): void;
  setFrictionCombineRule(rule: CoefficientCombineRule): void;
  setRestitutionCombineRule(rule: CoefficientCombineRule): void;
  setDensity(density: number): void;
  setMass(mass: number): void;
  collisionGroups(): InteractionGroups;
  solverGroups(): InteractionGroups;
  setCollisionGroups(groups: InteractionGroups): void;
  setSolverGroups(groups: InteractionGroups): void;
  activeHooks(): number;
  setActiveHooks(hooks: number): void;
  activeEvents(): number;
  setActiveEvents(events: number): void;
  activeCollisionTypes(): number;
  setActiveCollisionTypes(types: number): void;
  contactForceEventThreshold(): number;
  setContactForceEventThreshold(threshold: number): void;
  /** Cuboid half extents; null for other shapes. */
  halfExtents(target?: RapierVector): RapierVector | null;
  radius(): number;
  halfHeight(): number;
  roundRadius(): number;
}

// ---------------------------------------------------------------------------------------------
// Queries

/** `Ray`: one per World, reused by every raycast (§4.5). `dir` must be unit length. */
export interface Ray {
  origin: RapierVector;
  dir: RapierVector;
  pointAt(t: number): RapierVector;
}

/** `RayColliderHit` (castRay). */
export interface RayColliderHit {
  collider: Collider;
  timeOfImpact: number;
}

/** `RayColliderIntersection` (castRayAndGetNormal). */
export interface RayColliderIntersection {
  collider: Collider;
  timeOfImpact: number;
  normal: RapierVector;
}

/** `ColliderShapeCastHit` (castShape). */
export interface ColliderShapeCastHit {
  collider: Collider;
  time_of_impact: number;
  witness1: RapierVector;
  witness2: RapierVector;
  normal1: RapierVector;
  normal2: RapierVector;
}

/** A collider filter predicate (queries, KCC). Must read JS caches only (invariant P6). */
export type ColliderPredicate = (collider: Collider) => boolean;

// ---------------------------------------------------------------------------------------------
// Events and hooks

/** `TempContactForceEvent`, valid only inside the drain callback. */
export interface TempContactForceEvent {
  collider1(): ColliderHandle;
  collider2(): ColliderHandle;
  totalForce(target?: RapierVector): RapierVector;
  totalForceMagnitude(): number;
  maxForceDirection(target?: RapierVector): RapierVector;
  maxForceMagnitude(): number;
}

/** `EventQueue`: one auto-draining queue per World, passed to every step (§4.11). */
export interface EventQueue {
  drainCollisionEvents(
    callback: (handle1: ColliderHandle, handle2: ColliderHandle, started: boolean) => void,
  ): void;
  drainContactForceEvents(callback: (event: TempContactForceEvent) => void): void;
  clear(): void;
  free(): void;
}

/** `PhysicsHooks`: one object per World; hooks never call Rapier (invariant P6). */
export interface PhysicsHooks {
  filterContactPair(
    collider1: ColliderHandle,
    collider2: ColliderHandle,
    body1: RigidBodyHandle,
    body2: RigidBodyHandle,
  ): SolverFlags | null;
  filterIntersectionPair(
    collider1: ColliderHandle,
    collider2: ColliderHandle,
    body1: RigidBodyHandle,
    body2: RigidBodyHandle,
  ): boolean;
}

/** `TempContactManifold` (debug view contact points), valid only inside the callback. */
export interface TempContactManifold {
  normal(target?: RapierVector): RapierVector;
  numContacts(): number;
  numSolverContacts(): number;
  solverContactPoint(index: number, target?: RapierVector): RapierVector | null;
  solverContactDist(index: number): number;
}

/** `DebugRenderBuffers`: fresh arrays per call (hulls, trimeshes, heightfields only, §6.6). */
export interface DebugRenderBuffers {
  /** 3 floats per vertex, 2 vertices per segment. */
  readonly vertices: Float32Array;
  /** 4 floats (RGBA) per vertex. */
  readonly colors: Float32Array;
}

// ---------------------------------------------------------------------------------------------
// Character controller (§5.3)

/** `CharacterCollision`: pass a reused instance as `out` to computedCollision. */
export interface CharacterCollision {
  collider: Collider | null;
  translationDeltaApplied: RapierVector;
  translationDeltaRemaining: RapierVector;
  toi: number;
  witness1: RapierVector;
  witness2: RapierVector;
  normal1: RapierVector;
  normal2: RapierVector;
}

/** `KinematicCharacterController`: two per character (own move and carry, §6.1). */
export interface KinematicCharacterController {
  free(): void;
  /** Broken in 0.21 (returns a wrong vector); physics stores up itself. */
  up(): RapierVector;
  setUp(vector: RapierVector): void;
  offset(): number;
  setOffset(value: number): void;
  normalNudgeFactor(): number;
  setNormalNudgeFactor(value: number): void;
  slideEnabled(): boolean;
  setSlideEnabled(enabled: boolean): void;
  applyImpulsesToDynamicBodies(): boolean;
  setApplyImpulsesToDynamicBodies(enabled: boolean): void;
  characterMass(): number | null;
  setCharacterMass(mass: number | null): void;
  autostepEnabled(): boolean;
  autostepMaxHeight(): number | null;
  autostepMinWidth(): number | null;
  autostepIncludesDynamicBodies(): boolean | null;
  enableAutostep(maxHeight: number, minWidth: number, includeDynamicBodies: boolean): void;
  disableAutostep(): void;
  maxSlopeClimbAngle(): number;
  setMaxSlopeClimbAngle(radians: number): void;
  minSlopeSlideAngle(): number;
  setMinSlopeSlideAngle(radians: number): void;
  snapToGroundEnabled(): boolean;
  snapToGroundDistance(): number | null;
  enableSnapToGround(distance: number): void;
  disableSnapToGround(): void;
  /** Always EXCLUDE_SENSORS plus explicit groups: the KCC ignores the collider's own groups (§0.1). */
  computeColliderMovement(
    collider: Collider,
    desiredTranslationDelta: RapierVector,
    filterFlags?: QueryFilterFlags,
    filterGroups?: InteractionGroups,
    filterPredicate?: ColliderPredicate,
  ): void;
  computedMovement(target?: RapierVector): RapierVector;
  computedGrounded(): boolean;
  numComputedCollisions(): number;
  computedCollision(index: number, out?: CharacterCollision): CharacterCollision | null;
}

// ---------------------------------------------------------------------------------------------
// Joints (§6.3)

/** `JointData`: built by the JointData factories; `limits`/`limitsEnabled` may be set before creation. */
export interface JointData {
  anchor1: RapierVector;
  anchor2: RapierVector;
  axis: RapierVector;
  frame1: RapierRotation;
  frame2: RapierRotation;
  jointType: JointType;
  limitsEnabled: boolean;
  limits: number[];
  stiffness: number;
  damping: number;
  length: number;
}

/** `ImpulseJoint` (fixed, spherical) and the unit joints (revolute, prismatic) with limits and motors. */
export interface ImpulseJoint {
  readonly handle: ImpulseJointHandle;
  isValid(): boolean;
  body1(): RigidBody;
  body2(): RigidBody;
  type(): JointType;
  anchor1(target?: RapierVector): RapierVector;
  anchor2(target?: RapierVector): RapierVector;
  setAnchor1(position: RapierVector): void;
  setAnchor2(position: RapierVector): void;
  contactsEnabled(): boolean;
  setContactsEnabled(enabled: boolean): void;
}

/** `RevoluteImpulseJoint` / `PrismaticImpulseJoint` (`UnitImpulseJoint`). */
export interface UnitImpulseJoint extends ImpulseJoint {
  limitsEnabled(): boolean;
  limitsMin(): number;
  limitsMax(): number;
  setLimits(min: number, max: number): void;
  configureMotorModel(model: MotorModel): void;
  setMotorMaxForce(maxForce: number): void;
  configureMotorVelocity(targetVelocity: number, factor: number): void;
  configureMotorPosition(targetPosition: number, stiffness: number, damping: number): void;
  configureMotor(
    targetPosition: number,
    targetVelocity: number,
    stiffness: number,
    damping: number,
  ): void;
}

// ---------------------------------------------------------------------------------------------
// World

/** `RigidBodySet` / `ColliderSet` counts (stats). */
export interface RapierSet {
  len(): number;
}

/** `World`: one per Game (and per reset or rebuild). */
export interface RapierWorld {
  gravity: RapierVector;
  /** Rapier stores f32: physics sets `Math.fround(fixedDelta)` (§7.1). */
  timestep: number;
  numSolverIterations: number;
  readonly bodies: RapierSet;
  readonly colliders: RapierSet;
  free(): void;
  /** Always `step(eventQueue, hooks)` with both arguments, through the one stepRapier() (§4.11). */
  step(eventQueue?: EventQueue, hooks?: PhysicsHooks): void;
  /**
   * Copies the pose of every body moved since the last step (setTranslation, setRotation) to its
   * attached colliders; Rapier otherwise does that only inside a step.
   */
  propagateModifiedBodyPositionsToColliders(): void;
  createRigidBody(desc: RigidBodyDesc): RigidBody;
  createCollider(desc: ColliderDesc, parent?: RigidBody): Collider;
  removeRigidBody(body: RigidBody): void;
  removeCollider(collider: Collider, wakeUp: boolean): void;
  getRigidBody(handle: RigidBodyHandle): RigidBody;
  getCollider(handle: ColliderHandle): Collider;
  createCharacterController(offset: number): KinematicCharacterController;
  removeCharacterController(controller: KinematicCharacterController): void;
  createImpulseJoint(
    params: JointData,
    parent1: RigidBody,
    parent2: RigidBody,
    wakeUp: boolean,
  ): ImpulseJoint;
  removeImpulseJoint(joint: ImpulseJoint, wakeUp: boolean): void;
  getImpulseJoint(handle: ImpulseJointHandle): ImpulseJoint;
  castRay(
    ray: Ray,
    maxToi: number,
    solid: boolean,
    filterFlags?: QueryFilterFlags,
    filterGroups?: InteractionGroups,
    filterExcludeCollider?: Collider,
    filterExcludeRigidBody?: RigidBody,
    filterPredicate?: ColliderPredicate,
  ): RayColliderHit | null;
  castRayAndGetNormal(
    ray: Ray,
    maxToi: number,
    solid: boolean,
    filterFlags?: QueryFilterFlags,
    filterGroups?: InteractionGroups,
    filterExcludeCollider?: Collider,
    filterExcludeRigidBody?: RigidBody,
    filterPredicate?: ColliderPredicate,
  ): RayColliderIntersection | null;
  castShape(
    shapePos: RapierVector,
    shapeRot: RapierRotation,
    shapeVel: RapierVector,
    shape: RapierShape,
    targetDistance: number,
    maxToi: number,
    stopAtPenetration: boolean,
    filterFlags?: QueryFilterFlags,
    filterGroups?: InteractionGroups,
    filterExcludeCollider?: Collider,
    filterExcludeRigidBody?: RigidBody,
    filterPredicate?: ColliderPredicate,
  ): ColliderShapeCastHit | null;
  intersectionsWithShape(
    shapePos: RapierVector,
    shapeRot: RapierRotation,
    shape: RapierShape,
    callback: (collider: Collider) => boolean,
    filterFlags?: QueryFilterFlags,
    filterGroups?: InteractionGroups,
    filterExcludeCollider?: Collider,
    filterExcludeRigidBody?: RigidBody,
    filterPredicate?: ColliderPredicate,
  ): void;
  contactPairsWith(collider1: Collider, callback: (collider2: Collider) => void): void;
  contactPair(
    collider1: Collider,
    collider2: Collider,
    callback: (manifold: TempContactManifold, flipped: boolean) => void,
  ): void;
  intersectionPair(collider1: Collider, collider2: Collider): boolean;
  forEachCollider(callback: (collider: Collider) => void): void;
  forEachRigidBody(callback: (body: RigidBody) => void): void;
  forEachActiveRigidBody(callback: (body: RigidBody) => void): void;
  debugRender(
    filterFlags?: QueryFilterFlags,
    filterPredicate?: ColliderPredicate,
  ): DebugRenderBuffers;
}

// ---------------------------------------------------------------------------------------------
// Module

/** The `@dimforge/rapier3d-compat` module as `load_rapier.ts` returns it (after `init()`). */
export interface RapierModule {
  /** Instantiates the inlined WASM; await once per process before any other call. */
  init(): Promise<void>;
  version(): string;
  readonly World: new (gravity: RapierVector) => RapierWorld;
  readonly EventQueue: new (autoDrain: boolean) => EventQueue;
  readonly RigidBodyDesc: {
    dynamic(): RigidBodyDesc;
    fixed(): RigidBodyDesc;
    kinematicPositionBased(): RigidBodyDesc;
    kinematicVelocityBased(): RigidBodyDesc;
  };
  readonly ColliderDesc: {
    ball(radius: number): ColliderDesc;
    capsule(halfHeight: number, radius: number): ColliderDesc;
    cuboid(hx: number, hy: number, hz: number): ColliderDesc;
    roundCuboid(hx: number, hy: number, hz: number, borderRadius: number): ColliderDesc;
    cylinder(halfHeight: number, radius: number): ColliderDesc;
    cone(halfHeight: number, radius: number): ColliderDesc;
    /** null when Rapier rejects the hull (TAE6102). */
    convexHull(points: Float32Array): ColliderDesc | null;
    trimesh(vertices: Float32Array, indices: Uint32Array): ColliderDesc;
    heightfield(
      nrows: number,
      ncols: number,
      heights: Float32Array,
      scale: RapierVector,
    ): ColliderDesc;
    compound(
      shapes: RapierShape[],
      positions: RapierVector[],
      rotations: RapierRotation[],
    ): ColliderDesc;
  };
  readonly Ball: new (radius: number) => BallShape;
  readonly Cuboid: new (hx: number, hy: number, hz: number) => CuboidShape;
  readonly RoundCuboid: new (
    hx: number,
    hy: number,
    hz: number,
    borderRadius: number,
  ) => RapierShape;
  readonly Capsule: new (halfHeight: number, radius: number) => CapsuleShape;
  readonly Cylinder: new (halfHeight: number, radius: number) => RapierShape;
  readonly Cone: new (halfHeight: number, radius: number) => RapierShape;
  readonly Ray: new (origin: RapierVector, dir: RapierVector) => Ray;
  readonly CharacterCollision: new () => CharacterCollision;
  readonly JointData: {
    fixed(
      anchor1: RapierVector,
      frame1: RapierRotation,
      anchor2: RapierVector,
      frame2: RapierRotation,
    ): JointData;
    spherical(anchor1: RapierVector, anchor2: RapierVector): JointData;
    revolute(anchor1: RapierVector, anchor2: RapierVector, axis: RapierVector): JointData;
    prismatic(anchor1: RapierVector, anchor2: RapierVector, axis: RapierVector): JointData;
  };
  readonly RigidBodyType: RigidBodyTypeEnum;
  readonly ActiveEvents: ActiveEventsEnum;
  readonly ActiveHooks: ActiveHooksEnum;
  readonly ActiveCollisionTypes: ActiveCollisionTypesEnum;
  readonly SolverFlags: SolverFlagsEnum;
  readonly QueryFilterFlags: QueryFilterFlagsEnum;
  readonly CoefficientCombineRule: CoefficientCombineRuleEnum;
  readonly ShapeType: ShapeTypeEnum;
  readonly MotorModel: MotorModelEnum;
  readonly JointType: JointTypeEnum;
}

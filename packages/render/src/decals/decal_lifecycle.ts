/**
 * The decal lifecycle (M16 contract §16, REN-16), three-free: ages every decal by the Frame's
 * simulated delta, starts its fade when `lifetimeS` is over, keeps at most the Quality's limit of
 * decals that are not fading (the oldest starts its fade at once), and reports a decal whose fade
 * ended so the renderer despawns its Entity (a Frame-phase command, applied at the phase-end flush).
 *
 * - Age counts simulated seconds (`time.delta` of frame phases), so a paused Game freezes fades.
 * - The fade multiplier goes from 1 to 0 over `fadeOutS` (0: the decal ends in the Frame its fade
 *   starts). Opacity drawn = `decal.opacity × fade`.
 * - "Oldest" is the order decals were added (spawn order).
 *
 * Steady-state Frames allocate nothing (PERF-05). Used by the lazy decal renderer and tested
 * headless (`decal_lifecycle_test.ts`).
 *
 * @module
 */

import type { EntityId } from "@toyart/core";

/** The `decal` fields the lifecycle reads (live Component data). */
export interface DecalTiming {
  readonly lifetimeS: number;
  readonly fadeOutS: number;
}

/** A decal Entity as the lifecycle sees it. */
export interface DecalLifeSubject {
  readonly id: EntityId;
  readonly decal: DecalTiming;
}

/** One decal's lifecycle state. */
export interface DecalLife {
  readonly subject: DecalLifeSubject;
  /** Simulated seconds since it was added. */
  age: number;
  /** Age at which its fade started; -1 while not fading. */
  fadeStartAge: number;
  /** 1 until the fade starts, then down to 0. */
  fade: number;
}

/** Ages decals, applies the limit and reports finished fades (see the module doc). */
export class DecalLifecycle {
  /** Live decals, oldest first. */
  readonly #lives: DecalLife[] = [];
  readonly #byId = new Map<EntityId, DecalLife>();

  /** Decals tracked (fading ones included). */
  get count(): number {
    return this.#lives.length;
  }

  /** Decals not fading. */
  get active(): number {
    let active = 0;
    for (let index = 0; index < this.#lives.length; index++) {
      if (this.#lives[index].fadeStartAge < 0) active++;
    }
    return active;
  }

  /** Starts tracking a decal (age 0, newest). A tracked id is left as it is. */
  add(subject: DecalLifeSubject): DecalLife {
    const known = this.#byId.get(subject.id);
    if (known !== undefined) return known;
    const life: DecalLife = { subject, age: 0, fadeStartAge: -1, fade: 1 };
    this.#lives.push(life);
    this.#byId.set(subject.id, life);
    return life;
  }

  /** Stops tracking a decal (its Entity was despawned). */
  remove(id: EntityId): void {
    const life = this.#byId.get(id);
    if (life === undefined) return;
    this.#byId.delete(id);
    const index = this.#lives.indexOf(life);
    if (index >= 0) this.#lives.splice(index, 1);
  }

  /** The state of a tracked decal. */
  lifeOf(id: EntityId): DecalLife | undefined {
    return this.#byId.get(id);
  }

  /**
   * Advances every decal by `deltaS` simulated seconds under `limit` decals that are not fading;
   * calls `finished` for each decal whose fade ended this call (it is no longer tracked then).
   */
  update(deltaS: number, limit: number, finished: (subject: DecalLifeSubject) => void): void {
    const lives = this.#lives;
    let active = 0;
    for (let index = 0; index < lives.length; index++) {
      const life = lives[index];
      life.age += deltaS;
      const lifetime = life.subject.decal.lifetimeS;
      if (life.fadeStartAge < 0 && lifetime > 0 && life.age >= lifetime) {
        life.fadeStartAge = lifetime;
      }
      if (life.fadeStartAge < 0) active++;
    }
    // Over the limit: the oldest decals that are not fading start their fade now.
    for (let index = 0; index < lives.length && active > limit; index++) {
      const life = lives[index];
      if (life.fadeStartAge >= 0) continue;
      life.fadeStartAge = life.age;
      active--;
    }
    for (let index = 0; index < lives.length; index++) {
      const life = lives[index];
      if (life.fadeStartAge < 0) continue;
      const fadeOut = life.subject.decal.fadeOutS;
      const faded = life.age - life.fadeStartAge;
      life.fade = fadeOut > 0 ? Math.max(0, 1 - faded / fadeOut) : 0;
    }
    for (let index = lives.length - 1; index >= 0; index--) {
      const life = lives[index];
      if (life.fadeStartAge < 0 || life.fade > 0) continue;
      lives.splice(index, 1);
      this.#byId.delete(life.subject.id);
      finished(life.subject);
    }
  }

  /** Forgets every decal. */
  clear(): void {
    this.#lives.length = 0;
    this.#byId.clear();
  }
}

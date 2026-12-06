/**
 * Fake Local Players for the M20 Menu Owner tests (tests only, not exported from mod.ts): a
 * {@link FakePlayerInput} with a Binding Context stack and Frame-view presses the test sets, and
 * {@link installFakeDriver}, which puts a driver with extra Players into a headless Game's
 * `localPlayers` Resource so slot 0 stays the real `input` Resource.
 *
 * @module
 */

import type { World } from "@toyart/core";
import type {
  ActionName,
  Binding,
  BindingContexts,
  BindingDeviceKind,
  BindingsControl,
  Input,
  InputDevice,
  LocalPlayer,
  LocalPlayerDriver,
  LocalPlayerSlot,
} from "@toyart/input";

/** A Binding Context stack: the top receives input, nothing passes (every context blocks). */
class FakeContexts implements BindingContexts {
  readonly stack: string[] = ["gameplay"];
  readonly names = ["gameplay", "menu", "blocked", "dialog"];
  version = 0;
  /** Releases called so far (a release of an entry no longer on the stack counts too). */
  releases = 0;

  get top(): string {
    return this.stack[this.stack.length - 1];
  }

  isActive(name: string): boolean {
    return this.top === name;
  }

  push(name: string): () => void {
    const entry = new String(name);
    const entries = this.#entries;
    entries.push(entry);
    this.stack.push(name);
    this.version++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.releases++;
      const index = entries.indexOf(entry);
      entries.splice(index, 1);
      this.stack.splice(index + 1, 1);
      this.version++;
    };
  }

  readonly #entries: object[] = [];
}

/** An Input whose Frame view the test writes: `down` holds pressed Actions until cleared. */
export class FakePlayerInput implements Input {
  readonly contexts = new FakeContexts();
  /** Actions with a `pressed` edge in the current Frame view. */
  readonly down = new Set<string>();
  device: InputDevice = "gamepad";
  deviceVersion = 1;
  defaultDevice: BindingDeviceKind = "keyboardMouse";
  tickDevice: InputDevice = "none";
  /** Glyph lookups answer `glyphBinding` (null: unbound). */
  glyphBinding: Binding | null = null;
  readonly bindings = {
    glyphControl: (_target: unknown, _device: BindingDeviceKind): Binding | null =>
      this.glyphBinding,
  } as unknown as BindingsControl;

  pressed(action: ActionName): boolean {
    return this.down.has(action);
  }
  released(_action: ActionName): boolean {
    return false;
  }
  held(action: ActionName): boolean {
    return this.down.has(action);
  }
  value(action: ActionName): number {
    return this.down.has(action) ? 1 : 0;
  }
  axis(): never {
    return { x: 0, y: 0 } as never;
  }
  pressedWithin(): boolean {
    return false;
  }
  heldFor(): number {
    return 0;
  }
  tapped(): boolean {
    return false;
  }
  doubleTapped(): boolean {
    return false;
  }
  chordPressed(): boolean {
    return false;
  }
  consume(): void {}
  releaseAll(): void {}
  captureNext(): Promise<Binding | null> {
    return Promise.resolve(null);
  }
}

/** A driver whose Player list the test edits with join and leave. */
export interface FakeDriver extends LocalPlayerDriver {
  /** Adds a Player with `input` in `slot` and bumps `localPlayers.version`. */
  add(slot: LocalPlayerSlot, input: Input): void;
  /** Removes the Player in `slot` and bumps `localPlayers.version`. */
  remove(slot: LocalPlayerSlot): void;
}

/** The internal members of the `localPlayers` Resource this kit uses. */
interface LocalPlayersInternals {
  readonly players: readonly LocalPlayer[];
  installDriver(driver: LocalPlayerDriver, options: { max: number; joining: boolean }): void;
  markChanged(): void;
}

/** Installs a fake driver (slot 0 = the World's `input` Resource) into `world`'s `localPlayers`. */
export function installFakeDriver(world: World): FakeDriver {
  const local = world.resource("localPlayers") as unknown as LocalPlayersInternals;
  let players: LocalPlayer[] = [...local.players];
  const driver: FakeDriver = {
    get players() {
      return players;
    },
    pollFrame() {},
    latchTick() {},
    join: () => {
      throw new Error("FakeDriver.join: use add()");
    },
    leave(slot) {
      driver.remove(slot);
    },
    dispose() {},
    add(slot, input) {
      const player: LocalPlayer = {
        slot,
        input: input as LocalPlayer["input"],
        device: { kind: "gamepad", pad: slot },
        state: "active",
        joinTick: 0,
      };
      players = [...players, player].sort((a, b) => a.slot - b.slot);
      local.markChanged();
    },
    remove(slot) {
      players = players.filter((player) => player.slot !== slot);
      local.markChanged();
    },
  };
  local.installDriver(driver, { max: 4, joining: true });
  return driver;
}

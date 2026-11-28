import { assert, assertEquals, assertNotEquals, assertThrows } from "@std/assert";
import { isToyArtError, type ToyArtError } from "../errors/toyart_error.ts";
import { createSimulation, type Simulation } from "../loop/simulation.ts";
import { murmur3 } from "../random/murmur3.ts";
import type { RegisteredComponent, RegistryView } from "../schedule/registry.ts";
import type { ComponentData } from "./component.ts";
import type { Entity, EntityId } from "./entity.ts";
import { hashWorld } from "./hash_world.ts";
import { everyKindSample, type HashTestEveryKind, hashTestPlugin } from "./hash_world_fixture.ts";
import type { Fields } from "./schema.ts";
import type { World } from "./world.ts";

type EveryKind = ComponentData<typeof HashTestEveryKind>;

function createFixtureSimulation(): Simulation {
  return createSimulation({ plugins: [hashTestPlugin] });
}

/** Hash of a fresh World holding one Entity with the given `hashTestEveryKind` data. */
function hashOfSample(change: (sample: EveryKind) => void = () => {}): number {
  const simulation = createFixtureSimulation();
  try {
    const sample = everyKindSample();
    change(sample);
    simulation.world.spawn({ hashTestEveryKind: sample });
    return hashWorld(simulation.world);
  } finally {
    simulation.dispose();
  }
}

/** A World view with the same registry and Entities, but `entities` in another order. */
function withEntityOrder(world: World, order: readonly Entity[]): World {
  return {
    registry: world.registry,
    entities: order,
    get: (id: EntityId) => world.get(id),
  } as unknown as World;
}

/** murmur3 (seed 0) over uint32 words as little-endian bytes: the §3.5 definition. */
function murmur3OfWords(words: readonly number[]): number {
  const bytes = new Uint8Array(words.length * 4);
  const view = new DataView(bytes.buffer);
  words.forEach((word, i) => view.setUint32(i * 4, word >>> 0, true));
  return murmur3(bytes, 0);
}

/** The §3.5 words of a string: its length, then one word per UTF-16 code unit. */
function stringWords(text: string): number[] {
  return [text.length, ...Array.from(text, (_, i) => text.charCodeAt(i))];
}

/** The §3.5 words of a float64: its bits as two little-endian uint32 words. */
function float64Words(value: number): number[] {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value, true);
  return [view.getUint32(0, true), view.getUint32(4, true)];
}

Deno.test("hashWorld is murmur3 over the canonical words: ids ascending, Components by name", () => {
  const simulation = createFixtureSimulation();
  try {
    const world = simulation.world;
    world.spawn({ hashTestCounter: { count: 5 } });
    world.spawn({
      name: { value: "b" },
      hashTestCounter: { count: -3 },
    });
    const expected = murmur3OfWords([
      1,
      ...stringWords("hashTestCounter"),
      ...float64Words(5),
      2,
      ...stringWords("hashTestCounter"), // "hashTestCounter" < "name" in code-unit order
      ...float64Words(-3),
      ...stringWords("name"),
      ...stringWords("b"),
    ]);
    assertEquals(hashWorld(world), expected);
  } finally {
    simulation.dispose();
  }
});

Deno.test("an empty World hashes to murmur3 of no bytes", () => {
  const simulation = createFixtureSimulation();
  try {
    assertEquals(hashWorld(simulation.world), murmur3(new Uint8Array(0), 0));
  } finally {
    simulation.dispose();
  }
});

/** hashWorld of the {@link everyKindSample} World (Entity 1, nothing else). */
const PINNED_EVERY_KIND_HASH = 4012389478;

Deno.test("one fixture Component with every §3.5 field kind hashes to a pinned constant", () => {
  const hash = hashOfSample();
  assert(Number.isInteger(hash) && hash >= 0 && hash <= 0xffffffff, `${hash} is not a uint32`);
  // Pinned: a change here changes every recording's expected State Hash (§9.4). Change it only
  // together with the §3.5 table and the recordings.
  assertEquals(hash, PINNED_EVERY_KIND_HASH);
});

Deno.test("the same data spawned in another order with the same ids gives the same hash", () => {
  const first = createFixtureSimulation();
  const second = createFixtureSimulation();
  try {
    for (let i = 0; i < 3; i++) first.world.spawn({ hashTestCounter: { count: i } });
    first.world.add(first.world.get(2 as EntityId)!, "hashTestEveryKind", everyKindSample());
    first.world.add(first.world.get(2 as EntityId)!, "name", { value: "two" });

    // Same ids, Components added in the reverse order (other key insertion order on the Entity).
    const entities = [0, 1, 2].map(() => second.world.spawn({}));
    for (let i = 2; i >= 0; i--) {
      if (i === 1) {
        second.world.add(entities[i], "name", { value: "two" });
        second.world.add(entities[i], "hashTestEveryKind", everyKindSample());
      }
      second.world.add(entities[i], "hashTestCounter", { count: i });
    }
    assertEquals(hashWorld(second.world), hashWorld(first.world));
  } finally {
    first.dispose();
    second.dispose();
  }
});

Deno.test("the order of world.entities does not matter: Entities are hashed in ascending id", () => {
  const simulation = createFixtureSimulation();
  try {
    const world = simulation.world;
    for (let i = 0; i < 300; i++) world.spawn({ hashTestCounter: { count: i * 3 } });
    const expected = hashWorld(world);
    const reversed = [...world.entities].reverse();
    assertEquals(hashWorld(withEntityOrder(world, reversed)), expected);
    // A scrambled order (stride permutation) exercises the in-place sort on a larger range.
    const scrambled = world.entities.map((_, i, all) => all[(i * 7) % all.length]);
    assertEquals(new Set(scrambled).size, 300);
    assertEquals(hashWorld(withEntityOrder(world, scrambled)), expected);
  } finally {
    simulation.dispose();
  }
});

Deno.test("the same record built with its keys inserted in another order gives the same hash", () => {
  const forwards = hashOfSample((sample) => {
    sample.scores = { alpha: 2, mid: 3, zeta: 1 };
  });
  const backwards = hashOfSample((sample) => {
    sample.scores = { zeta: 1, mid: 3, alpha: 2 };
  });
  assertEquals(backwards, forwards);
  assertNotEquals(
    hashOfSample((sample) => {
      sample.scores = { alpha: 3, mid: 2, zeta: 1 };
    }),
    forwards,
  );
});

Deno.test("every small data change changes the hash", () => {
  const base = hashOfSample();
  const changes: Record<string, (sample: EveryKind) => void> = {
    "one float bit": (s) => {
      s.number = 1.5000000000000002;
    },
    "-0 instead of 0": (s) => {
      s.offset.x = 0;
      s.offset.y = -0;
    },
    "an absent optional": (s) => {
      delete s.note;
    },
    "a variant case": (s) => {
      s.shape = { kind: "box", size: { x: 0.4, y: 0, z: 0 } };
    },
    "an enum string": (s) => {
      s.mode = "jump";
    },
    "a vec3 component": (s) => {
      s.position.z = -3.0000001;
    },
    "a quat component": (s) => {
      s.rotation.w = 0.7071067811865475;
    },
    "a boolean": (s) => {
      s.flag = false;
    },
    "a list item": (s) => {
      s.items = [1, 2, 4];
    },
    "a list length": (s) => {
      s.items = [1, 2, 3, 0];
    },
    "a keyed record value": (s) => {
      s.axes.x = true;
    },
    "an entity reference": (s) => {
      s.target = 1 as EntityId;
    },
    "a range bound": (s) => {
      s.range = [-1, 2.5];
    },
    "a nested object field": (s) => {
      s.nested.b = "gears";
    },
  };
  for (const [label, change] of Object.entries(changes)) {
    assertNotEquals(hashOfSample(change), base, label);
  }
  // -0 and 0 differ on their own, not only together with the other change above.
  const zero = hashOfSample((s) => {
    s.offset.y = 0;
  });
  const negativeZero = hashOfSample((s) => {
    s.offset.y = -0;
  });
  assertNotEquals(negativeZero, zero);
});

Deno.test("components and exclude narrow what is hashed", () => {
  const simulation = createFixtureSimulation();
  try {
    const world = simulation.world;
    const entity = world.spawn({ hashTestCounter: { count: 1 }, name: { value: "a" } });
    const full = hashWorld(world);
    const counterOnly = hashWorld(world, { components: ["hashTestCounter"] });
    const withoutName = hashWorld(world, { exclude: ["name"] });
    assertEquals(withoutName, counterOnly);
    assertNotEquals(counterOnly, full);

    world.add(entity, "name", { value: "b" });
    assertNotEquals(hashWorld(world), full);
    assertEquals(hashWorld(world, { exclude: ["name"] }), withoutName);
    assertEquals(hashWorld(world, { components: ["hashTestCounter"] }), counterOnly);
    // Both options together: the intersection minus the excluded names.
    assertEquals(
      hashWorld(world, { components: ["hashTestCounter", "name"], exclude: ["name"] }),
      counterOnly,
    );
  } finally {
    simulation.dispose();
  }
});

Deno.test("unknown Component names in components or exclude throw TAE1001 with did-you-mean", () => {
  const simulation = createFixtureSimulation();
  try {
    for (const options of [{ components: ["hashTestCountr"] }, { exclude: ["hashTestCountr"] }]) {
      const error = assertThrows(() =>
        hashWorld(simulation.world, options as unknown as Parameters<typeof hashWorld>[1])
      ) as ToyArtError;
      assert(isToyArtError(error, "TAE1001"), String(error));
      assert(error.message.includes("hashWorld()"), error.message);
      assert(error.message.includes("hashTestCounter"), error.message);
    }
  } finally {
    simulation.dispose();
  }
});

/** A minimal World with one Component schema and one Entity, for schemas no Plugin would accept. */
function fakeWorld(components: RegisteredComponent[], entity: Record<string, unknown>): World {
  const registry = {
    components: () => components,
    similarNames: () => [],
  } as unknown as RegistryView;
  const entities = [{ id: 1, ...entity } as unknown as Entity];
  return {
    registry,
    entities,
    get: (id: number) => entities.find((e) => e.id === id),
  } as unknown as World;
}

function fakeComponent(name: string, fields: Fields): RegisteredComponent {
  return {
    name,
    plugin: "test",
    doc: "",
    fields,
    behavior: false,
    visual: false,
  } as RegisteredComponent;
}

Deno.test("a field kind without a §3.5 row throws on the first call for its schema", () => {
  const fields = { odd: { kind: "matrix4" } } as unknown as Fields;
  const world = fakeWorld([fakeComponent("hashTestOdd", fields)], { hashTestOdd: { odd: 1 } });
  assertThrows(() => hashWorld(world), Error, 'field kind "matrix4" at hashTestOdd.odd');
});

Deno.test("Components registered after a first hash are hashed by the next call", () => {
  const counterFields = { count: { kind: "integer", default: 0 } } as unknown as Fields;
  const components = [fakeComponent("hashTestA", counterFields)];
  const world = fakeWorld(components, { hashTestA: { count: 1 }, hashTestB: { count: 2 } });
  const before = hashWorld(world);
  components.push(fakeComponent("hashTestB", counterFields));
  const after = hashWorld(world);
  assertNotEquals(after, before);
  assertEquals(
    after,
    murmur3OfWords([
      1,
      ...stringWords("hashTestA"),
      ...float64Words(1),
      ...stringWords("hashTestB"),
      ...float64Words(2),
    ]),
  );
});

Deno.test("optional, variant, record, list and literal rows encode as the §3.5 table says", () => {
  const fields = {
    maybe: { kind: "optional", field: { kind: "boolean", default: false } },
    shape: {
      kind: "variant",
      tag: "kind",
      default: "a",
      cases: { a: {}, b: { n: { kind: "number", default: 0 } } },
    },
    map: { kind: "record", value: { kind: "boolean", default: false } },
    list: { kind: "list", item: { kind: "entity" }, maxLength: 4, default: [] },
    version: { kind: "literal", value: 3 },
  } as unknown as Fields;
  const data = {
    maybe: undefined,
    shape: { kind: "b", n: 2 },
    map: { "b": true, "B": false },
    list: [null, 4],
    version: 3,
  };
  const world = fakeWorld([fakeComponent("hashTestRows", fields)], { hashTestRows: data });
  assertEquals(
    hashWorld(world),
    murmur3OfWords([
      1,
      ...stringWords("hashTestRows"),
      0xffffffff, // absent optional
      1, // variant case index of "b"
      ...float64Words(2),
      2, // record entry count, then "B" (0x42) before "b" (0x62)
      ...stringWords("B"),
      0,
      ...stringWords("b"),
      1,
      2, // list length, then entity ids (null = 0)
      0,
      4,
      ...stringWords("3"), // a number literal as its decimal string
    ]),
  );
});

Deno.test("visual Components are outside the default set and included when listed (M03 §2.1)", () => {
  const simulation = createFixtureSimulation();
  try {
    const world = simulation.world;
    world.spawn({ hashTestCounter: { count: 5 } });
    const before = hashWorld(world);
    const counterOnly = world.spawn({ hashTestCounter: { count: 7 } });
    const withCounter = hashWorld(world);
    world.add(counterOnly, "hashTestVisual", { wobble: 0.5 });
    assertEquals(hashWorld(world), withCounter, "a visual Component changes no default hash");
    assertEquals(
      hashWorld(world, { exclude: ["hashTestCounter"] }),
      murmur3OfWords([1, 2]),
      "exclude subtracts from the default set, which never holds visual Components",
    );
    assertEquals(
      hashWorld(world, { components: ["hashTestVisual"] }),
      murmur3OfWords([1, 2, ...stringWords("hashTestVisual"), ...float64Words(0.5)]),
      "a listed visual Component is hashed",
    );
    assertNotEquals(before, withCounter);
  } finally {
    simulation.dispose();
  }
});

Deno.test("the no-options call skips Entities with only visual Components, not empty ones", () => {
  const simulation = createFixtureSimulation();
  try {
    const world = simulation.world;
    world.spawn({ hashTestCounter: { count: 1 } });
    const base = hashWorld(world);
    world.spawn({ hashTestVisual: { wobble: 2 } });
    assertEquals(hashWorld(world), base, "an only-visual Entity is skipped entirely");
    assertEquals(
      hashWorld(world, { exclude: [] }),
      murmur3OfWords([1, ...stringWords("hashTestCounter"), ...float64Words(1), 2]),
      "with options every live id is encoded as in M02",
    );
    world.spawn({});
    assertEquals(
      hashWorld(world),
      murmur3OfWords([1, ...stringWords("hashTestCounter"), ...float64Words(1), 3]),
      "an Entity without Components is still encoded by id",
    );
  } finally {
    simulation.dispose();
  }
});

/**
 * Vendor-neutral Glyphs and texts (M05 contract §9.3, §19.3): the Glyph sources, every String
 * Table and Glyph Set, and the docs touched by M05 contain no entry of the deny-list of console
 * vendor, product and controller terms; String Tables and Glyph Sets also name no face-button
 * shape. The deny-list is stored as SHA-256 hashes of lowercase words, so this repository never
 * names those terms itself; every word of a scanned file is hashed and compared.
 *
 * @module
 */

import { assertEquals } from "@std/assert";

/** SHA-256 of console vendor, product and controller names (lowercase single words). */
const VENDOR_TERM_HASHES: ReadonlySet<string> = new Set([
  "f711da60664c04c146d7a47b722c38a8d0bf46c3f52c2084c5c8d1cb78138e73",
  "501d5acb4acc06d85d1fe1979a5d36b68f2becc069756164f763fc8bd275d0f0",
  "c0a4942143e872cd1ae29fc759e04526de2e909ac1732734d38550a29c2e2516",
  "587d392b6c7680ec7656baf143511491e62c4ec6f459c21cce6953e6f1707bd7",
  "091ba53e43b66946de42bce0fe51c856c2d4a4bca27e82d9292c4fc697947995",
  "3e2c9e4840a6855396c6406a861b9b22aad6400e19864b105fcde43791f8ae85",
  "d16e501817c6975402e866e84177aeab75a1d370e0c3fbd03134acdfa314afb5",
  "02858715e0bd93bf3c6720d2a555ed2412b6f2c10f103fc1afe589ea27f61fd3",
  "6899cafd8fe080dd152799167960e7645d317720617dbd1f8078f7099d390918",
  "44cddc3f1be25271c8c2a824d85521ee8087db49c90efed6c5b884c995f4dd90",
  "636d5cd504cefab94e1e0137cd59621995668bb81866b1f265cd7c18a98564e5",
  "f3c1f895fdb1ac14c19166f4d606f9c8be3805ec2d4596dbf344d75a8c41e3a6",
  "fc3af03c2dc096a01970bbb4cd55c552315ed3003329a41f89687989eb16b5d7",
  "96cf8c608159ea01eedd738cc67f70d4cf6cca97310a57bb923198f48c37e6bb",
  "1db0046b8b195ee7f40e37963486baf6ed774f803e32049da6956eea3abf532c",
  "ce37c0e0a0281596a071adf5f9f8aac999b51ba3c806d6b1221b4851b932d862",
  "5193d512f9d5172c781f21e9870dd309c295257651b2cd7ce8f533055e8ba385",
  "2af0a392449422493846ce0cfd3bba86564ea6e724694e01dcbb5cfada4e7f38",
  "2957507e9c300d13300bc6418b3851e42392a7dceb7a2f83f24046d7060adeb9",
  "d2882518d60c01334263170b9b8086d4efa1ee5a1b97f6590eaaae0c43412a2e",
  "04a222acecca1accaf056ac08737451b6d4def875d8d69549b38739d1561e97f",
  "08981ef0fc5aa901b08455f31041580b152994b254013c96681be19c6a8ca6ac",
  "1d0f7e15d6ed1142469f27e7990673b80dad8ddf273304dbc7681138c8db9a74",
]);

/** SHA-256 of face-button shape names (checked in String Tables and Glyph Sets only). */
const SHAPE_TERM_HASHES: ReadonlySet<string> = new Set([
  "0a3f13c673af2389ecb9576de99764a56b808071862d4ba81083519d9fdba28f",
  "4ba3e8e3765f2970eb37fae535353dd623d40a0507848c3c1dd240a5a7eb995e",
  "b3986952b145da5f0e4bd416f3b948e9864b57895675886c1deb83c16a9beadc",
  "8a39178d327e72a92d3b9800e55c5e95930f7ef61605464fe8cb43899abd1367",
]);

const ROOT = new URL("../../../../", import.meta.url);
const SELF = new URL(import.meta.url).pathname;

/** Files under `directory` (relative to the repo root) whose names pass `accept`; absent: none. */
async function filesUnder(directory: string, accept: (name: string) => boolean): Promise<URL[]> {
  const found: URL[] = [];
  const base = new URL(directory.endsWith("/") ? directory : `${directory}/`, ROOT);
  try {
    for await (const entry of Deno.readDir(base)) {
      const url = new URL(entry.name, base);
      if (entry.isDirectory) {
        found.push(...await filesUnder(url.href.slice(ROOT.href.length), accept));
      } else if (entry.isFile && accept(entry.name)) found.push(url);
    }
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
  return found;
}

async function appDirectories(subdirectory: string): Promise<string[]> {
  const apps: string[] = [];
  for await (const entry of Deno.readDir(new URL("apps/", ROOT))) {
    if (entry.isDirectory) apps.push(`apps/${entry.name}/${subdirectory}`);
  }
  return apps;
}

async function sha256(word: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(word));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Hashes of every word of `text` that are in `hashes`. */
async function termHashesIn(
  text: string,
  hashes: ReadonlySet<string>,
  cache: Map<string, string>,
): Promise<string[]> {
  const found: string[] = [];
  for (const word of new Set(text.toLowerCase().match(/[a-z0-9]+/g) ?? [])) {
    let hash = cache.get(word);
    if (hash === undefined) cache.set(word, hash = await sha256(word));
    if (hashes.has(hash)) found.push(hash.slice(0, 12));
  }
  return found;
}

/** "file: word-hash" for every word of `files` whose hash is in `hashes`. */
async function hits(files: readonly URL[], hashes: ReadonlySet<string>): Promise<string[]> {
  const found: string[] = [];
  const cache = new Map<string, string>();
  for (const file of files) {
    if (file.pathname === SELF) continue;
    const name = file.href.slice(ROOT.href.length);
    for (const hash of await termHashesIn(await Deno.readTextFile(file), hashes, cache)) {
      found.push(`${name}: ${hash}`);
    }
  }
  return found;
}

const isData = (suffix: string) => (name: string) => name.endsWith(suffix);

async function stringTablesAndGlyphSets(): Promise<URL[]> {
  const files = await filesUnder("packages/ui/strings", isData(".strings.json"));
  for (const directory of await appDirectories("content")) {
    files.push(
      ...await filesUnder(
        directory,
        (name) => name.endsWith(".strings.json") || name.endsWith(".glyphs.json"),
      ),
    );
  }
  return files;
}

Deno.test("Glyph sources, String Tables, Glyph Sets and M05 docs name no console vendor or product", async () => {
  const files = [
    ...await filesUnder("packages/ui/src/glyphs", (name) => name.endsWith(".ts")),
    ...await stringTablesAndGlyphSets(),
    ...[
      "docs/architecture/m05-runtime-api.md",
      "docs/roadmap/m05-ui-layer.md",
      "docs/features.md",
      "docs/demo-game.md",
      "CONTEXT.md",
      "packages/ui/README.md",
      "packages/input/README.md",
    ].map((path) => new URL(path, ROOT)),
  ];
  assertEquals(await hits(files, VENDOR_TERM_HASHES), []);
});

Deno.test("String Tables and Glyph Sets name no face-button shape", async () => {
  assertEquals(await hits(await stringTablesAndGlyphSets(), SHAPE_TERM_HASHES), []);
});

Deno.test("the scan finds a listed term (self-check with a hashed word)", async () => {
  const probe = new Set([await sha256("round")]);
  const found = await termHashesIn("Press the ROUND button", probe, new Map());
  assertEquals(found.length, 1);
});

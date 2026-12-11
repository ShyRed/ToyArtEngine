/**
 * Shared pieces of `deno task ui:vendor`: the planned output files, reading a pinned npm package
 * from the `node_modules/` folder Deno fills from its npm cache (`nodeModulesDir: "auto"`,
 * `deno install`), and formatting generated TypeScript with `deno fmt`.
 *
 * @module
 */

/** One file `ui:vendor` writes, with a repository-relative path (forward slashes). */
export interface VendorFile {
  readonly path: string;
  readonly bytes: Uint8Array;
}

/** A pinned npm package, read from `node_modules/<name>/`. */
export interface VendorPackage {
  readonly name: string;
  readonly version: string;
  readText(path: string): Promise<string>;
  readBytes(path: string): Promise<Uint8Array>;
}

/** The version the root `deno.json` pins for `name` (`"npm:<name>@<version>"`). */
export async function pinnedVersion(root: URL, name: string): Promise<string> {
  const config = JSON.parse(await Deno.readTextFile(new URL("deno.json", root))) as {
    imports?: Record<string, string>;
  };
  const specifier = config.imports?.[name];
  const prefix = `npm:${name}@`;
  if (specifier === undefined || !specifier.startsWith(prefix)) {
    throw new Error(`the root deno.json does not pin "${name}" as ${prefix}<version>`);
  }
  return specifier.slice(prefix.length);
}

/** Opens a pinned package; fails when it is missing or another version is installed. */
export async function readPackage(root: URL, name: string): Promise<VendorPackage> {
  const version = await pinnedVersion(root, name);
  const dir = new URL(`node_modules/${name}/`, root);
  let installed: string;
  try {
    installed = (JSON.parse(await Deno.readTextFile(new URL("package.json", dir))) as {
      version: string;
    }).version;
  } catch (cause) {
    throw new Error(`${name} is not installed in node_modules/; run \`deno install\``, { cause });
  }
  if (installed !== version) {
    throw new Error(
      `node_modules/${name} is ${installed}, deno.json pins ${version}; run \`deno install\``,
    );
  }
  return {
    name,
    version,
    readText: (path) => Deno.readTextFile(new URL(path, dir)),
    readBytes: (path) => Deno.readFile(new URL(path, dir)),
  };
}

/**
 * Formats TypeScript source with the repository's `deno fmt` settings, repeated until stable:
 * one pass over generated code is not always a fixed point (a long `new URL(...)` member chain
 * moves again on the second pass), and `deno task fmt` must not change a generated file.
 */
export async function formatTypeScript(root: URL, text: string): Promise<string> {
  let current = text;
  for (let pass = 0; pass < 4; pass++) {
    const formatted = await formatOnce(root, current);
    if (formatted === current) return formatted;
    current = formatted;
  }
  throw new Error("deno fmt did not reach a stable result in 4 passes");
}

async function formatOnce(root: URL, text: string): Promise<string> {
  const command = new Deno.Command("deno", {
    args: ["fmt", "--ext", "ts", "-"],
    cwd: root,
    stdin: "piped",
    stdout: "piped",
    stderr: "piped",
  });
  const child = command.spawn();
  const writer = child.stdin.getWriter();
  await writer.write(new TextEncoder().encode(text));
  await writer.close();
  const { code, stdout, stderr } = await child.output();
  if (code !== 0) throw new Error(`deno fmt failed: ${new TextDecoder().decode(stderr)}`);
  return new TextDecoder().decode(stdout);
}

/** Byte equality of two files. */
export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * A licence text with LF line endings: the packages ship CRLF, and the repository stores text as
 * LF (`.gitattributes`), so a byte copy would never match its checkout.
 */
export function withLfLineEndings(bytes: Uint8Array): Uint8Array {
  const text = new TextDecoder().decode(bytes).replaceAll("\r\n", "\n");
  return new TextEncoder().encode(text);
}

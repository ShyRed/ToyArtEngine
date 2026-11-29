/**
 * Test helpers of the import tool: temporary fixture Projects, GLB JSON chunks and folder digests.
 * Used by the `*_test.ts` files next to it; never by the import itself.
 *
 * @module
 */

import { defineProject, projectContentUrl } from "@toyart/engine";
import { sha256, writeFileWithParents } from "./content_files.ts";
import { directoryUrl, type FoundProject } from "./projects.ts";

/** A temporary fixture Project whose content folder holds `files` (content-relative paths). */
export interface FixtureProject {
  readonly project: FoundProject;
  /** The temporary folder (file: URL ending in "/"); remove it with {@link removeFixture}. */
  readonly dir: URL;
  readonly contentRoot: URL;
}

/** Creates a temporary Project folder with a `content/` folder holding `files`. */
export async function createFixtureProject(
  files: Readonly<Record<string, Uint8Array | string>>,
  name = "fixture",
): Promise<FixtureProject> {
  const dir = directoryUrl(await Deno.makeTempDir({ prefix: "toyart-import-" }));
  const definition = defineProject({ name, projectUrl: new URL("toyart.project.ts", dir).href });
  const contentRoot = projectContentUrl(definition);
  for (const [path, content] of Object.entries(files)) {
    const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
    await writeFileWithParents(new URL(path, contentRoot), bytes);
  }
  return {
    project: { definition, moduleUrl: new URL("toyart.project.ts", dir), contentRoot },
    dir,
    contentRoot,
  };
}

/** Removes a fixture folder. */
export async function removeFixture(fixture: FixtureProject): Promise<void> {
  await Deno.remove(fixture.dir, { recursive: true });
}

/** The JSON chunk of a GLB file. */
export function glbJson(bytes: Uint8Array): Record<string, unknown> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const length = view.getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length)));
}

/** Every file under `root` with its SHA-256, sorted by path: equal digests mean equal folders. */
export async function folderDigest(root: URL): Promise<string[]> {
  const lines: string[] = [];
  async function walk(prefix: string) {
    for await (const entry of Deno.readDir(new URL(prefix, root))) {
      const path = `${prefix}${entry.name}`;
      if (entry.isDirectory) await walk(`${path}/`);
      else lines.push(`${path} ${await sha256(await Deno.readFile(new URL(path, root)))}`);
    }
  }
  await walk("");
  return lines.sort();
}

/**
 * Path rules of the Vite content plugin (AST-09, M04 §10.9): Windows backslashes normalized,
 * content-relative paths, the folders and files that are never served (`source/`, sidecars), and
 * the content type per extension.
 *
 * @module
 */

/** "C:\\a\\b" -> "C:/a/b"; trailing slashes removed (except a bare root). */
export function toPosixPath(path: string): string {
  const posix = path.replaceAll("\\", "/");
  return posix.length > 1 && posix.endsWith("/") ? posix.replace(/\/+$/, "") : posix;
}

/** Join a base directory and a relative path with "/" ("a/b" + "c" -> "a/b/c"; "./c" and "c/" tolerated). */
export function joinPath(base: string, relative: string): string {
  const cleaned = toPosixPath(relative).replace(/^\.\//, "");
  if (/^([A-Za-z]:)?\//.test(cleaned)) return cleaned; // already absolute
  return `${toPosixPath(base)}/${cleaned}`;
}

/** Comparison form of an absolute path: "/" separators, lower-case drive letter on Windows. */
function comparable(path: string): string {
  return toPosixPath(path).replace(
    /^([A-Z]):/,
    (_match, drive: string) => `${drive.toLowerCase()}:`,
  );
}

/** `file` relative to `root` with "/" separators, or null when `file` is not inside `root`. */
export function relativeToRoot(root: string, file: string): string | null {
  const rootPath = comparable(root);
  const filePath = comparable(file);
  if (!filePath.startsWith(`${rootPath}/`)) return null;
  return filePath.slice(rootPath.length + 1);
}

/** Folders of the content root the dev server never serves or scans for documents. */
const NEVER_SCANNED = ["source/", "imported/", "schemas/", "node_modules/"];

/** True for content files that are never served: `source/**` and `*.asset.json` sidecars. */
export function isNeverServed(file: string): boolean {
  return file.startsWith("source/") || file.endsWith(".asset.json");
}

/** True for files whose changes the plugin ignores entirely (sources, sidecars, generated schemas). */
export function isIgnoredChange(file: string): boolean {
  return isNeverServed(file) || file.startsWith("schemas/") || file.startsWith("node_modules/");
}

/** True for content-relative paths that may hold Data Documents (scanned on the fly in dev). */
export function isDocumentCandidate(file: string): boolean {
  return file.endsWith(".json") && file !== "assets.manifest.json" &&
    !file.endsWith(".asset.json") && !NEVER_SCANNED.some((folder) => file.startsWith(folder));
}

/** The manifest file name inside the content root. */
export const MANIFEST_FILE = "assets.manifest.json";

/** "/content/" form of a URL prefix: leading and trailing slash. */
export function normalizeBase(base: string): string {
  const trimmed = base.replace(/^\/+|\/+$/g, "");
  return trimmed === "" ? "/" : `/${trimmed}/`;
}

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".json": "application/json; charset=utf-8",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".ktx2": "image/ktx2",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".bin": "application/octet-stream",
};

/** HTTP content type of a content file by extension. */
export function contentTypeOf(file: string): string {
  const dot = file.lastIndexOf(".");
  const extension = dot < 0 ? "" : file.slice(dot).toLowerCase();
  return CONTENT_TYPES[extension] ?? "application/octet-stream";
}

/**
 * Small file path helpers for the Game codegen (POSIX and Windows paths), so the package needs no
 * path library: absolute checks, resolving through file URLs, and file URLs for dynamic imports.
 *
 * @module
 */

const WINDOWS_DRIVE = /^[A-Za-z]:[\\/]/;

/** True for `/x`, `C:\x`, `C:/x` and `\\server\x`. */
export function isAbsolute(path: string): boolean {
  return path.startsWith("/") || path.startsWith("\\\\") || WINDOWS_DRIVE.test(path);
}

/** The `file:` URL of an absolute path. */
export function toFileUrl(path: string): URL {
  const slashed = path.replaceAll("\\", "/");
  return new URL(`file://${WINDOWS_DRIVE.test(path) ? "/" : ""}${slashed}`);
}

/** The path of a `file:` URL (a drive letter path on Windows). */
export function fromFileUrl(url: URL): string {
  const path = decodeURIComponent(url.pathname);
  return /^\/[A-Za-z]:\//.test(path) ? path.slice(1) : path;
}

/** `path` resolved against the absolute folder `base` (`..` and `.` collapse). */
export function resolve(base: string, path: string): string {
  if (isAbsolute(path)) return fromFileUrl(toFileUrl(path));
  const folder = base.endsWith("/") || base.endsWith("\\") ? base : `${base}/`;
  return fromFileUrl(new URL(path.replaceAll("\\", "/"), toFileUrl(folder)));
}

/** `folder` + `path`, normalized. */
export function join(folder: string, path: string): string {
  return resolve(folder, path);
}

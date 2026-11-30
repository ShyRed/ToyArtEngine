/**
 * The Project uploads API (M08 §12.1, §14.2 over the M06 routes `/api/projects/{projectId}/assets`):
 * list, upload and delete textures and meshes, read the uploads manifest and fetch the blob files
 * it names with the session's access token.
 *
 * @module
 */

import { netErrors } from "../net_errors.ts";
import type { NetHttp } from "../net_types.ts";

/** An uploaded Asset as the server describes it (AssetDto, M06 §11.1). */
export interface UploadedAssetInfo {
  readonly id: string;
  readonly kind: "texture" | "mesh";
  readonly mediaType: string;
  readonly fileName: string;
  readonly sha256: string;
  readonly size: number;
  readonly width?: number;
  readonly height?: number;
  readonly createdAt: string;
}

/**
 * The uploads manifest (M08 §14.2): an `assetManifest` Data Document whose entries name blob files
 * relative to `/api/projects/{projectId}/` (`blobs/sha256-<hex>`). The same shape as
 * `AssetManifestDocument` of `@toyart/assets`, written out here because net imports only core.
 */
export interface UploadsManifestDocument {
  readonly type: "assetManifest";
  readonly formatVersion: 1;
  readonly importer: number;
  readonly assets: Readonly<Record<string, UploadsManifestEntry>>;
}

/** One upload in the manifest. */
export interface UploadsManifestEntry {
  readonly type: "texture" | "mesh";
  /** `blobs/sha256-<hex>`. */
  readonly file: string;
  /** `sha256-<hex>`. */
  readonly hash: string;
  readonly size: number;
  readonly deps: readonly string[];
  /** Textures: what the server knows about the image (TextureMeta). */
  readonly meta?: {
    readonly width: number;
    readonly height: number;
    readonly colorSpace: "srgb" | "linear";
    readonly mipmaps: boolean;
    readonly format: "ktx2-etc1s" | "ktx2-uastc" | "png" | "jpg" | "webp";
  };
}

/** The uploads of one Project on the Game server. */
export interface ProjectAssetsClient {
  /** Every upload, sorted by id. */
  list(): Promise<readonly UploadedAssetInfo[]>;
  /** POST with X-ToyArt-File-Name (lower-cased by the client) and optional X-ToyArt-Asset-Id. */
  upload(file: Blob, fileName: string, assetId?: string): Promise<UploadedAssetInfo>;
  delete(id: string): Promise<void>;
  /** The uploads manifest (§14.2). */
  manifest(): Promise<UploadsManifestDocument>;
  /**
   * The bytes of a manifest entry's `file` (`blobs/sha256-<hex>`), fetched with the access token:
   * an `AssetSource` for the uploads manifest is `{ description, fetch: (f) => fetchFile(f) }`.
   * Another `file` rejects with TAE8001.
   */
  fetchFile(file: string): Promise<ArrayBuffer>;
}

/** A blob file of the uploads manifest. */
const BLOB_FILE = /^blobs\/sha256-[0-9a-f]{64}$/;

/** The route of a Project. */
function projectPath(projectId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}`;
}

/** Creates the uploads client of `projectId` over authenticated HTTP. Problems throw TAE8002. */
export function createProjectAssetsClient(
  http: NetHttp,
  projectId: string,
  serverUrl: string,
): ProjectAssetsClient {
  const project = projectPath(projectId);
  const assets = `${project}/assets`;
  return {
    async list() {
      const answer = await http.request<{ assets: UploadedAssetInfo[] }>("GET", assets);
      return answer.body?.assets ?? [];
    },
    async upload(file: Blob, fileName: string, assetId?: string) {
      const headers: Record<string, string> = {
        "Content-Type": "application/octet-stream",
        "X-ToyArt-File-Name": fileName.toLowerCase(),
      };
      if (assetId !== undefined) headers["X-ToyArt-Asset-Id"] = assetId;
      const answer = await http.request<UploadedAssetInfo>("POST", assets, { body: file, headers });
      if (answer.body === null) {
        throw netErrors.serverUnavailable({ serverUrl, reason: "the upload answer had no body" });
      }
      return answer.body;
    },
    async delete(id: string) {
      await http.request("DELETE", `${assets}/${encodeURIComponent(id)}`);
    },
    async manifest() {
      const answer = await http.request<UploadsManifestDocument>("GET", `${assets}/manifest`);
      if (answer.body === null) {
        throw netErrors.serverUnavailable({ serverUrl, reason: "the uploads manifest was empty" });
      }
      return answer.body;
    },
    async fetchFile(file: string) {
      if (!BLOB_FILE.test(file)) {
        throw netErrors.serverUnavailable({
          serverUrl,
          reason: `"${file}" is not a blob file of the uploads manifest`,
        });
      }
      const answer = await http.request("GET", `${project}/${file}`, { binary: true });
      if (answer.bytes === undefined) {
        throw netErrors.serverUnavailable({ serverUrl, reason: `${file} answered no bytes` });
      }
      return answer.bytes;
    },
  };
}

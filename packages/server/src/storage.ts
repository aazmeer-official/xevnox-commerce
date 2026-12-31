import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { newId } from "./db.js";
import { fail } from "./errors.js";

export interface StorageProvider {
  readonly name: string;
  /** Stores the bytes and returns the public URL. */
  put(key: string, body: Buffer, contentType: string): Promise<{ url: string }>;
  /** Only needed when the API itself should serve the files at /media/:key. */
  read?(key: string): Promise<Buffer | null>;
}

const KINDS = [
  {
    ext: "png",
    type: "image/png",
    test: (b: Buffer) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  { ext: "jpg", type: "image/jpeg", test: (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: "gif", type: "image/gif", test: (b: Buffer) => b.toString("latin1", 0, 4) === "GIF8" },
  { ext: "webp", type: "image/webp", test: (b: Buffer) => b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP" },
] as const;
export const mediaType = (key: string): string => KINDS.find((k) => key.endsWith(`.${k.ext}`))?.type ?? "application/octet-stream";

/** The type is decided from the bytes, never from the client's header. SVG is refused because it can carry scripts. */
export async function storeImage(storage: StorageProvider | undefined, body: unknown) {
  if (!storage) fail("VALIDATION_ERROR", "No storage provider is configured");
  if (!Buffer.isBuffer(body) || !body.length) fail("VALIDATION_ERROR", "Send the image bytes as the request body");
  const kind = KINDS.find((k) => k.test(body)) ?? fail("VALIDATION_ERROR", "Only PNG, JPEG, GIF and WebP images are accepted");
  return storage.put(`${newId("img")}.${kind.ext}`, body, kind.type);
}

/** Local disk storage for development and single-server deployments. */
export function diskStorage(o: { dir: string; publicUrl: string }): StorageProvider {
  const root = resolve(o.dir);
  const safe = (key: string) => (/^img_[a-f0-9]+\.(png|jpg|gif|webp)$/.test(key) ? join(root, key) : null);
  return {
    name: "disk",
    async put(key, body) {
      const path = safe(key) ?? fail("VALIDATION_ERROR", "Invalid media key");
      await mkdir(root, { recursive: true });
      await writeFile(path, body);
      return { url: `${o.publicUrl.replace(/\/$/, "")}/media/${key}` };
    },
    async read(key) {
      const path = safe(key);
      return path ? readFile(path).catch(() => null) : null;
    },
  };
}

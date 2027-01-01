import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { audit, newId, one, type Pool } from "./db.js";
import { fail } from "./errors.js";
import { countUpload } from "./platform.js";

export interface StorageProvider {
  readonly name: string;
  /** Stores the bytes and returns the public URL. */
  put(key: string, body: Buffer, contentType: string): Promise<{ url: string }>;
  /** Only needed when the API itself should serve the files at /media/:key. */
  read?(key: string): Promise<Buffer | null>;
  /** Files that are sold. They must not be reachable by any public URL. Without these three, digital products cannot be used. */
  putPrivate?(key: string, body: Buffer, contentType: string): Promise<void>;
  readPrivate?(key: string): Promise<Buffer | null>;
  removePrivate?(key: string): Promise<void>;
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

export const isImageKey = (key: string): boolean => /^img_[a-f0-9]+\.(png|jpg|gif|webp)$/.test(key);

/** The type is decided from the bytes, never from the client's header. SVG is refused because it can carry scripts. */
export async function storeImage(storage: StorageProvider | undefined, body: unknown, count?: (bytes: number) => Promise<unknown>) {
  if (!storage) fail("VALIDATION_ERROR", "No storage provider is configured");
  if (!Buffer.isBuffer(body) || !body.length) fail("VALIDATION_ERROR", "Send the image bytes as the request body");
  const kind = KINDS.find((k) => k.test(body)) ?? fail("VALIDATION_ERROR", "Only PNG, JPEG, GIF and WebP images are accepted");
  await count?.(body.length);
  return storage.put(`${newId("img")}.${kind.ext}`, body, kind.type);
}

/** Adds a file to a variant of a digital product. It is always sent as a download, so the browser never runs what is inside. */
export async function storeFile(
  pool: Pool,
  storage: StorageProvider | undefined,
  storeId: string,
  variantId: string,
  filename: string,
  body: unknown,
  actor: string,
) {
  if (!storage?.putPrivate || !storage.readPrivate) fail("VALIDATION_ERROR", "The storage provider cannot keep private files");
  if (!Buffer.isBuffer(body) || !body.length) fail("VALIDATION_ERROR", "Send the file as the request body");
  const variant = await one(pool, "SELECT p.kind FROM variants v JOIN products p ON p.id=v.product_id WHERE v.store_id=$1 AND v.id=$2", [
    storeId,
    variantId,
  ]);
  if (!variant) fail("INVALID_PRODUCT_VARIANT", "Variant not found");
  if (variant.kind !== "digital") fail("VALIDATION_ERROR", "Only digital products can have files");
  // No path separators, quotes or control characters: the name ends up in a response header and on the customer's disk.
  const name = filename
    .replace(/[^\p{L}\p{N}._ ()-]/gu, "_")
    .replace(/^\.+/, "")
    .trim()
    .slice(0, 150);
  if (!name) fail("VALIDATION_ERROR", "The file needs a name");
  await countUpload(pool, storeId, body.length);
  const id = newId("file");
  await storage.putPrivate(id, body, "application/octet-stream");
  await pool.query(
    "INSERT INTO digital_files (id,store_id,variant_id,storage_key,filename,content_type,size) VALUES ($1,$2,$3,$1,$4,'application/octet-stream',$5)",
    [id, storeId, variantId, name, body.length],
  );
  await audit(pool, storeId, actor, "file.added", variantId, { file: id, filename: name });
  return { id, filename: name, size: body.length };
}
export async function removeFile(pool: Pool, storage: StorageProvider | undefined, storeId: string, id: string, actor: string) {
  const row =
    (await one(pool, "DELETE FROM digital_files WHERE store_id=$1 AND id=$2 RETURNING storage_key, variant_id, size", [storeId, id])) ??
    fail("NOT_FOUND", "File not found");
  await countUpload(pool, storeId, -row.size);
  await storage?.removePrivate?.(row.storage_key);
  await audit(pool, storeId, actor, "file.removed", row.variant_id, { file: id });
}

/** Local disk storage for development and single-server deployments. */
export function diskStorage(o: { dir: string; publicUrl: string }): StorageProvider {
  const root = resolve(o.dir);
  const image = (key: string) => (isImageKey(key) ? join(root, key) : null);
  const file = (key: string) => (/^file_[a-f0-9]+$/.test(key) ? join(root, "private", key) : fail("VALIDATION_ERROR", "Invalid file key"));
  return {
    name: "disk",
    async put(key, body) {
      const path = image(key) ?? fail("VALIDATION_ERROR", "Invalid media key");
      await mkdir(root, { recursive: true });
      await writeFile(path, body);
      return { url: `${o.publicUrl.replace(/\/$/, "")}/media/${key}` };
    },
    async read(key) {
      const path = image(key);
      return path ? readFile(path).catch(() => null) : null;
    },
    async putPrivate(key, body) {
      await mkdir(join(root, "private"), { recursive: true, mode: 0o700 });
      await writeFile(file(key), body, { mode: 0o600 });
    },
    async readPrivate(key) {
      return readFile(file(key)).catch(() => null);
    },
    async removePrivate(key) {
      await rm(file(key), { force: true });
    },
  };
}

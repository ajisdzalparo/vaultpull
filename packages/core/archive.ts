import {
  randomBytes,
  createCipheriv,
  createDecipheriv,
  createHash,
} from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { open, rename, unlink, stat } from "node:fs/promises";
import { Readable, Writable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { encrypt, decrypt } from "./crypto";
export async function archive(
  input: Readable,
  file: string,
  key: Buffer,
  id: string,
  progress = (n: number) => {
    void n;
  },
) {
  const dek = randomBytes(32),
    iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", dek, iv);
  c.setAAD(Buffer.from(id));
  const hash = createHash("sha256");
  let size = 0;
  const tmp = file + ".part";
  const handle = await open(tmp, "wx", 0o600);
  try {
    await handle.writeFile(Buffer.concat([encrypt(dek, key, id), iv]));
    await handle.close();
    await pipeline(
      input,
      new Transform({
        transform(chunk, _, cb) {
          size += chunk.length;
          hash.update(chunk);
          progress(size);
          cb(null, chunk);
        },
      }),
      c,
      createWriteStream(tmp, { flags: "a" }),
    );
    if (!size) throw Error("Arsip kosong");
    const digest = hash.digest("hex");
    const out = await open(tmp, "a");
    try {
      await out.writeFile(c.getAuthTag());
      await out.sync();
    } finally {
      await out.close();
    }
    await verify(tmp, key, id, digest);
    await rename(tmp, file);
    return { hash: digest, size };
  } finally {
    await handle.close();
    await unlink(tmp).catch(() => {});
  }
}
export async function stream(file: string, key: Buffer, id: string) {
  const { size } = await stat(file);
  if (size <= 88) throw Error("Arsip terpotong");
  const f = await open(file, "r"),
    head = Buffer.alloc(72),
    tag = Buffer.alloc(16);
  try {
    await f.read(head, 0, 72, 0);
    await f.read(tag, 0, 16, size - 16);
  } finally {
    await f.close();
  }
  const d = createDecipheriv(
    "aes-256-gcm",
    decrypt(head.subarray(0, 60), key, id),
    head.subarray(60),
  );
  d.setAAD(Buffer.from(id));
  d.setAuthTag(tag);
  return createReadStream(file, { start: 72, end: size - 17 })
    .on("error", (e) => d.destroy(e))
    .pipe(d);
}
export async function verify(
  file: string,
  key: Buffer,
  id: string,
  expected: string,
) {
  const hash = createHash("sha256");
  await pipeline(
    await stream(file, key, id),
    new Writable({
      write(b, _, cb) {
        hash.update(b);
        cb();
      },
    }),
  );
  if (hash.digest("hex") !== expected) throw Error("Checksum salah");
}

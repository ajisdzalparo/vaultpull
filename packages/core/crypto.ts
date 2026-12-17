import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
  createHash,
} from "node:crypto";
export const sha = (data: Buffer | string) =>
  createHash("sha256").update(data).digest("hex");
export function encrypt(data: Buffer, key: Buffer, aad: string) {
  const iv = randomBytes(12),
    c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from(aad));
  const body = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}
export function decrypt(data: Buffer, key: Buffer, aad: string) {
  const c = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
  c.setAAD(Buffer.from(aad));
  c.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([c.update(data.subarray(28)), c.final()]);
}
function derive(pass: string, salt: Buffer) {
  return scryptSync(pass, salt, 32, {
    N: 131072,
    r: 8,
    p: 1,
    maxmem: 256 * 1024 * 1024,
  });
}
export function seal(data: Buffer, pass: string, aad: string) {
  const salt = randomBytes(16),
    key = randomBytes(32);
  return Buffer.concat([
    salt,
    encrypt(key, derive(pass, salt), aad),
    encrypt(data, key, aad),
  ]);
}
export function open(data: Buffer, pass: string, aad: string) {
  return decrypt(
    data.subarray(76),
    decrypt(data.subarray(16, 76), derive(pass, data.subarray(0, 16)), aad),
    aad,
  );
}
export function rotate(data: Buffer, pass: string, next: string, aad: string) {
  const key = decrypt(
    data.subarray(16, 76),
    derive(pass, data.subarray(0, 16)),
    aad,
  );
  const salt = randomBytes(16);
  return Buffer.concat([
    salt,
    encrypt(key, derive(next, salt), aad),
    data.subarray(76),
  ]);
}

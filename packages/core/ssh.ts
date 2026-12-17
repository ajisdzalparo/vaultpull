import { Client, utils } from "ssh2";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import type { Profile, IdentitySecret } from "../protocol";
export function inspectIdentity(s: IdentitySecret) {
  if (!s.privateKey) {
    if (!s.password || s.passphrase) throw Error("Kredensial belum lengkap");
    return "";
  }
  const parsed = utils.parseKey(s.privateKey, s.passphrase || undefined);
  if (parsed instanceof Error || !parsed.isPrivateKey())
    throw Error("Private key atau passphrase tidak valid");
  return (
    parsed.type +
    " SHA256:" +
    createHash("sha256")
      .update(parsed.getPublicSSH())
      .digest("base64")
      .replace(/=+$/, "")
  );
}
export function connect(
  p: Profile,
  password: string | IdentitySecret,
  pin: string,
): Promise<Client> {
  return new Promise((resolve, reject) => {
    const client = new Client();
    client.on("error", reject).once("ready", () => resolve(client));
    client.connect({
      host: p.host,
      port: p.port,
      username: p.user,
      readyTimeout: 15000,
      hostVerifier: (raw: Buffer) => {
        const fingerprint =
          "SHA256:" +
          createHash("sha256").update(raw).digest("base64").replace(/=+$/, "");
        if (!pin) reject(Error(fingerprint));
        else if (pin !== fingerprint) reject(Error("Fingerprint SSH berubah"));
        return pin === fingerprint;
      },
      ...(typeof password === "string"
        ? p.keyPath
          ? { privateKey: readFileSync(p.keyPath) }
          : { password }
        : {
            privateKey: password.privateKey || undefined,
            passphrase: password.passphrase || undefined,
            password: password.password || undefined,
          }),
    });
  });
}
export const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";
export function exec(c: Client, command: string, input = ""): Promise<string> {
  return new Promise((resolve, reject) =>
    c.exec(command, (err, ch) => {
      if (err) return reject(err);
      const chunks: Buffer[] = [];
      let size = 0,
        code = -1;
      ch.stderr.resume();
      ch.on("exit", (n: number) => (code = n))
        .on("error", reject)
        .on("data", (b: Buffer) => {
          size += b.length;
          if (size > 1048576) {
            ch.destroy();
            reject(Error("Maksimal 1 MiB"));
          } else chunks.push(b);
        })
        .on("close", () =>
          code === 0
            ? resolve(Buffer.concat(chunks).toString())
            : reject(Error("Operasi SSH gagal")),
        );
      ch.end(input);
    }),
  );
}
export async function pull(c: Client, path: string, container?: string) {
  if (!container)
    return exec(
      c,
      "test -f " +
        quote(path) +
        " && test ! -L " +
        quote(path) +
        " && cat -- " +
        quote(path),
    );
  const vars = JSON.parse(
    await exec(
      c,
      "docker inspect --format '{{json .Config.Env}}' " + quote(container),
    ),
  ) as string[];
  return vars
    .map(
      (x) =>
        x.slice(0, x.indexOf("=") + 1) +
        JSON.stringify(x.slice(x.indexOf("=") + 1)),
    )
    .join("\n");
}
export function pushCommand(path: string, expected: string, incoming: string) {
  return `set -eu
umask 077
f=${quote(path)}
test -f "$f" && test ! -L "$f" || exit 1
test "$(stat -c %u "$f")" = "$(id -u)"
t=$(mktemp "$f.tmp.XXXXXXXX")
trap 'rm -f -- "$t"' EXIT
cat > "$t"
test "$(sha256sum < "$t" | cut -d ' ' -f1)" = ${quote(incoming)}
chmod 600 "$t"
exec 9<"$f"
flock -x 9
check(){ test ! -L "$f" && test "$(sha256sum < "$f" | cut -d ' ' -f1)" = ${quote(expected)}; }
check || exit 1
b=$(mktemp "$f.bak.XXXXXXXX")
cat "$f" > "$b"
test "$(sha256sum < "$b" | cut -d ' ' -f1)" = ${quote(expected)}
chmod 600 "$b"
check || exit 1
mv -T -- "$t" "$f"`;
}
export function redact(s: string) {
  return s.replace(
    /\b[\w+.-]+:\/\/\S+|(?:token|password|secret|authorization)\s*[:=]\s*[^\n]+/gi,
    "[redacted]",
  );
}

import { Server, utils } from "ssh2";
import test from "node:test";
import assert from "node:assert/strict";
import { connect, pull } from "../../packages/core/ssh";
import { RemoteAdapter } from "../../packages/core/adapter";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { archive, stream } from "../../packages/core/archive";
test("SSH TOFU, changed pin rejected before auth, pinned pull", async () => {
  const key = utils.generateKeyPairSync("ed25519");
  const user = utils.generateKeyPairSync("ed25519");
  const dir = await mkdtemp(join(tmpdir(), "vp-ssh-"));
  const keyPath = join(dir, "identity");
  await writeFile(keyPath, user.private, { mode: 0o600 });
  const publicKey = utils.parseKey(user.public);
  assert(!(publicKey instanceof Error));
  let restored = "";
  let attempts = 0;
  const server = new Server({ hostKeys: [key.private] }, (c) => {
    c.on("error", () => {})
      .on("authentication", (ctx) => {
        attempts++;
        if (ctx.method === "password" && ctx.password === "test-pass")
          return ctx.accept();
        if (
          ctx.method === "publickey" &&
          publicKey.getPublicSSH().equals(ctx.key.data) &&
          (!ctx.signature ||
            publicKey.verify(ctx.blob!, ctx.signature) === true)
        )
          return ctx.accept();
        ctx.reject(["password", "publickey"]);
      })
      .on("ready", () =>
        c.on("session", (accept) =>
          accept().on("exec", (accept, _reject, info) => {
            const stream = accept();
            if (info.command.includes("pg_restore")) {
              stream
                .on("data", (b: Buffer) => (restored += b.toString()))
                .on("end", () => {
                  stream.exit(0);
                  stream.end();
                });
              return;
            }
            stream.write(
              info.command.includes("pg_dump") ? "PGDMP-test" : "FOO=bar",
            );
            stream.exit(0);
            stream.end();
          }),
        ),
      );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert(address && typeof address !== "string");
  const p = {
    id: "test",
    name: "host",
    host: "127.0.0.1",
    port: address.port,
    user: "test",
    provider: "",
    keyPath: "",
  };
  try {
    let pin = "";
    await assert.rejects(connect(p, "", ""), (err: Error) => {
      pin = err.message;
      return pin.startsWith("SHA256:");
    });
    await assert.rejects(connect(p, "", pin + "bad"), /berubah/);
    assert.equal(attempts, 0);
    const client = await connect(p, "test-pass", pin);
    try {
      assert.equal(await pull(client, "/test"), "FOO=bar");
    } finally {
      client.end();
    }
    const imported = await connect(
      p,
      { privateKey: user.private, password: "", passphrase: "" },
      pin,
    );
    imported.end();
    const keyed = await connect({ ...p, keyPath }, "", pin);
    try {
      const a = new RemoteAdapter(keyed),
        dek = randomBytes(32),
        file = join(dir, "test.enc");
      const service = {
        id: "s",
        profileId: "p",
        name: "test",
        mode: "bare",
        engine: "postgres",
        target: "db",
        dbUser: "backup",
        container: "",
      } as const;
      await archive(await a.backup(service), file, dek, "run");
      await a.restore(service, await stream(file, dek, "run"));
      assert.equal(restored, "PGDMP-test");
    } finally {
      keyed.end();
    }
  } finally {
    server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

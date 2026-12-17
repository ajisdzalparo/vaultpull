import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp, rm, appendFile, readdir } from "node:fs/promises";
import { Readable } from "node:stream";
import { Store } from "../../packages/core/store";
import { seal, open, rotate, sha } from "../../packages/core/crypto";
import { archive, verify } from "../../packages/core/archive";
import { validate, diff, format } from "../../packages/core/env";
import { retain } from "../../packages/core/retention";
import { anomalies } from "../../packages/verifier";
import { request } from "../../packages/protocol";
import { redact, quote } from "../../packages/core/ssh";
import { command } from "../../packages/core/adapter";
import { parseDiscovery, parseEnvDiscovery } from "../../packages/core/discovery";
const id = randomUUID(),
  serviceId = randomUUID(),
  s = {
    id: serviceId,
    profileId: id,
    engine: "mariadb",
    name: "Test",
    target: "demo",
    container: "db",
    dbUser: "dbuser",
    mode: "docker",
  } as const;
test("envelope rotation preserves payload", () => {
  const b = seal(Buffer.from("x"), "first", "1"),
    c = rotate(b, "first", "next", "1");
  assert.deepEqual(c.subarray(76), b.subarray(76));
  assert.equal(open(c, "next", "1").toString(), "x");
  assert.throws(() => open(c, "first", "1"));
  assert.throws(() => open(c, "next", "2"));
});
test("env validation, comments and masked diff", () => {
  assert.throws(() => validate("A=1\nA=2", ""));
  assert.throws(() => validate('A="wrong', ""));
  assert.throws(() => validate("A=", "A="));
  assert.throws(() => validate("B=1", "A="));
  assert.deepEqual(validate('A="1#2" # ok\r\nB=ok', "A="), {
    A: "1#2",
    B: "ok",
  });
  assert.deepEqual(
    diff("A=old\nB=b", "A=new\nC=c").map((x) => x.status),
    ["Berubah", "Dihapus", "Ditambah"],
  );
  assert.match(format("A=$USER", "yaml"), /\$\$USER/);
});
test("revision isolation, stale edits, rollback, lock", () => {
  const store = new Store(":memory:");
  store.unlock("passphrase for tests");
  store.profile({
    id,
    name: "x",
    user: "a",
    host: "localhost",
    port: 22,
    provider: "",
    keyPath: "",
  });
  store.service(s);
  const r = {
    op: "save",
    base: 0,
    serviceId,
    stage: "production",
    raw: "TOKEN=secret42",
    example: "TOKEN=",
    note: "alpha",
  } as const;
  store.save(r);
  assert.throws(() => store.save(r));
  assert.equal(store.read(serviceId, "local").version, 0);
  assert.equal(store.db.serialize().includes("secret42"), false);
  store.save({ ...r, base: 1, raw: "TOKEN=secret43" });
  const result = store.save({ ...r, op: "rollback", base: 2, version: 1 });
  assert.equal(result.version, 3);
  assert.equal(result.raw, r.raw);
  store.lock();
  assert.throws(() => store.read(serviceId, "production"));
  assert.throws(() => store.unlock("wrong"));
  store.unlock("passphrase for tests");
  assert.equal(store.read(serviceId, "production").version, 3);
  store.db.close();
});
test("archive round trip, partial cleanup, corruption", async () => {
  const tmp = await mkdtemp(join(tmpdir(), "vaultpull-")),
    file = join(tmp, "a.enc"),
    key = randomBytes(32);
  try {
    await assert.rejects(archive(Readable.from([]), file, key, id));
    await assert.rejects(
      archive(
        Readable.from(
          (async function* () {
            yield "x";
            throw Error("abort");
          })(),
        ),
        file,
        key,
        id,
      ),
    );
    assert.deepEqual(await readdir(tmp), []);
    const { hash } = await archive(Readable.from(["hello"]), file, key, id);
    assert.equal(hash, sha("hello"));
    await verify(file, key, id, hash);
    await appendFile(file, "!");
    await assert.rejects(verify(file, key, id, hash));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
test("retention safety floor and anomaly", () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({
    serviceId,
    id: String(i),
    status: "success",
    hash: "verified",
    size: 1,
    created: "2026-10-10 0" + i + ":00:00",
  }));
  assert.deepEqual(
    [...retain(rows, { hour: 1, day: 1, week: 1, month: 1, year: 1 })],
    ["9", "8", "7"],
  );
  assert.deepEqual(anomalies(29, [100]), ["size"]);
});
test("remote guards, redaction and dump selection", () => {
  assert.match(command(s), /mariadb-dump/);
  assert.match(
    command({ ...s, engine: "postgres" }, true),
    /--no-owner --no-privileges/,
  );
  assert.equal(quote("can't"), "'can'\\''t'");
  assert(!redact("password=abc").includes("abc"));
  assert.throws(() =>
    request.parse({
      op: "pull",
      serviceId,
      stage: "local",
      path: "/srv/../secret",
    }),
  );
  assert.throws(() => request.parse({ op: "restore", id }));
});
test("passphrase rotation and single-use recovery preserve vault key", () => {
  const store = new Store(":memory:");
  store.unlock("initial passphrase 1");
  const originalKey = Buffer.from(store.requireKey());
  store.profile({
    id,
    name: "x",
    user: "a",
    host: "localhost",
    port: 22,
    provider: "",
    keyPath: "",
  });
  store.service(s);
  store.save({
    op: "save",
    base: 0,
    serviceId,
    stage: "production",
    raw: "KEY=keep-me",
    example: "",
    note: "v1",
  });
  store.db
    .prepare("INSERT OR REPLACE INTO settings VALUES('hello',?)")
    .run(Buffer.from("wrapped"));
  assert.equal(store.list().hello, true);
  assert.throws(() =>
    store.changePassphrase("initial passphrase 1", "initial passphrase 1"),
  );
  store.changePassphrase("initial passphrase 1", "rotated passphrase 2");
  assert.equal(store.list().hello, false);
  store.lock();
  assert.throws(() => store.unlock("initial passphrase 1"));
  store.unlock("rotated passphrase 2");
  assert.deepEqual(store.requireKey(), originalKey);
  assert.equal(store.read(serviceId, "production").raw, "KEY=keep-me");
  const code = store.createRecovery("rotated passphrase 2");
  assert.match(code, /^VP1-[\w-]{43}$/);
  assert.equal(store.list().recovery, true);
  store.lock();
  store.recover(code, "recovered passphrase 3");
  assert.equal(store.list().recovery, false);
  assert.throws(() => store.recover(code, "another passphrase 4"));
  assert.throws(() => store.unlock("rotated passphrase 2"));
  store.unlock("recovered passphrase 3");
  assert.deepEqual(store.requireKey(), originalKey);
  assert.equal(store.read(serviceId, "production").raw, "KEY=keep-me");
  store.db.close();
});
test("discovery infers project group for containers and volumes", () => {
  const output = [
    "===CONTAINERS===",
    JSON.stringify([
      "/satumoment-postgres",
      "postgres:16-alpine",
      "running",
      "postgres",
      "/home/ubuntu/satumoment",
      "/home/ubuntu/satumoment/docker-compose.yml",
      "satumoment",
      "POSTGRES_DB=undanginyuk",
      "POSTGRES_USER=undanginyuk",
    ]),
    "===VOLUMES===",
    "satumoment_minio_data",
    "windi_windi_db",
    "===SYSTEMD===",
    "===DONE===",
  ].join("\n");
  const items = parseDiscovery(output);
  const pg = items.find((i) => i.source === "postgres");
  const minioVol = items.find((i) => i.target === "satumoment_minio_data");
  const windiVol = items.find((i) => i.target === "windi_windi_db");
  assert.equal(pg?.project, "satumoment");
  assert.equal(pg?.composeDir, "/home/ubuntu/satumoment");
  assert.equal(minioVol?.project, "satumoment");
  assert.equal(windiVol?.project, "windi");
  assert.equal(
    request.parse({ op: "pruneRuns", serviceId, keep: 3 }).op,
    "pruneRuns",
  );
  assert.throws(() =>
    request.parse({ op: "pruneRuns", serviceId, keep: 0 }),
  );
  assert.equal(request.parse({ op: "deleteRun", id }).op, "deleteRun");
  const parsedRestore = request.parse({
    op: "restore",
    id,
    targetServiceId: serviceId,
    confirm: "RESTORE",
  });
  assert.equal(parsedRestore.op, "restore");
  assert.equal(
    parsedRestore.op === "restore" ? parsedRestore.targetServiceId : undefined,
    serviceId,
  );
  const envs = parseEnvDiscovery(
    [
      "===ENVS===",
      "CTR|satumoment|satumoment-web",
      "FILE|satumoment|/home/ubuntu/satumoment/.env",
      "FILE|bad|/home/ubuntu/../etc/passwd",
      "===DONE===",
    ].join("\n"),
  );
  assert.deepEqual(envs, [
    { project: "satumoment", path: "/home/ubuntu/satumoment/.env" },
    { project: "satumoment", container: "satumoment-web" },
  ]);
});

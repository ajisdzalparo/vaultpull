import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { utils } from "ssh2";
import { inspectIdentity } from "../../packages/core/ssh";
import { Store } from "../../packages/core/store";
test("keychain isolates secret, shares reference, rejects deletion until unused", () => {
  const db = new Store(":memory:");
  db.unlock("test vault passphrase");
  const id = randomUUID(),
    user = "operator";
  const value = Buffer.from("protected-for-test");
  const identity = {
    id,
    name: "Portfolio",
    user,
    fingerprint: "",
    hasPassword: true,
  };
  db.addIdentity(identity, value);
  assert.throws(() => db.addIdentity({ ...identity, id: randomUUID() }, value));
  assert.deepEqual(db.identity(id), value);
  assert(!db.db.serialize().includes(value));
  const profile = {
    id: randomUUID(),
    user,
    name: "one",
    provider: "",
    keyPath: "",
    identityId: id,
    host: "example.test",
    port: 22,
  };
  db.profile(profile);
  db.profile({ ...profile, id: randomUUID(), host: "other.test" });
  assert.equal(db.list().profiles.filter((p) => p.identityId === id).length, 2);
  assert.throws(() => db.removeIdentity(id));
  db.lock();
  assert.throws(() => db.identity(id));
  assert.deepEqual(db.list().identities, []);
  db.unlock("test vault passphrase");
  assert.deepEqual(db.identity(id), value);
  db.db.prepare("DELETE FROM profiles").run();
  db.removeIdentity(id);
  assert.throws(() => db.identity(id));
  db.db.close();
});
test("reject public key and wrong key passphrase", () => {
  const pair = utils.generateKeyPairSync("ed25519", {
    rounds: 16,
    cipher: "aes256-ctr",
    passphrase: "sample",
  });
  const s = { password: "", privateKey: pair.private, passphrase: "sample" };
  assert.match(inspectIdentity(s), /^ssh-ed25519 SHA256:/);
  assert.throws(() => inspectIdentity({ ...s, privateKey: pair.public }));
  assert.throws(() => inspectIdentity({ ...s, passphrase: "wrong" }));
});

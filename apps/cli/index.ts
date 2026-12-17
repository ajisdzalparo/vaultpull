import { join } from "node:path";
import { existsSync } from "node:fs";
import { Store } from "../../packages/core/store";
import { verify } from "../../packages/verifier";
async function main() {
  const [, , action, dir, id] = process.argv;
  if (
    !dir ||
    !["list", "verify"].includes(action) ||
    !existsSync(join(dir, "vaultpull.db"))
  )
    throw Error("vaultpull-cli list|verify <vault-directory> [run-id]");
  const store = new Store(join(dir, "vaultpull.db"));
  try {
    const { runs } = store.list();
    if (action === "list") return console.table(runs);
    const run = runs.find((r) => r.id === id && r.status === "success");
    if (!run || !process.env.VAULTPULL_PASSWORD)
      throw Error("Missing run or VAULTPULL_PASSWORD");
    store.unlock(process.env.VAULTPULL_PASSWORD);
    await verify(
      join(dir, run.id + ".enc"),
      store.requireKey(),
      run.id,
      run.hash,
    );
    console.log("SHA-256 OK", id);
  } finally {
    store.lock();
    store.db.close();
  }
}
main().catch(() => {
  console.error(
    "Usage: vaultpull-cli list|verify <vault-directory> [run-id]. Check vault, passphrase and archive.",
  );
  process.exitCode = 1;
});

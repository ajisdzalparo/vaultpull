import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import electron from "electron";
const directory = mkdtempSync(join(tmpdir(), "vaultpull-test-"));
const packaged = process.argv[2];
try {
  const run = spawnSync(
    packaged || electron,
    [...(packaged ? [] : ["."]), "--user-data-dir=" + directory, "--smoke"],
    { timeout: 90000, encoding: "utf8" },
  );
  if (run.error) throw run.error;
  console.log(run.stdout, run.stderr);
  if (run.status !== 0 || !run.stdout.includes("VaultPull smoke true true"))
    throw Error("Startup test failed: " + run.status);
} finally {
  rmSync(directory, { recursive: true, force: true, maxRetries: 5 });
}

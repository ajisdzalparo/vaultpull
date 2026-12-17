import { build } from "esbuild";
import { access, stat } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createRequire } from "node:module";
await build({
  entryPoints: {
    main: "apps/desktop/main.ts",
    preload: "apps/desktop/preload.ts",
    worker: "apps/desktop/worker.ts",
    "vaultpull-cli": "apps/cli/index.ts",
  },
  outdir: "dist",
  outExtension: { ".js": ".cjs" },
  platform: "node",
  bundle: true,
  external: ["electron", "better-sqlite3", "ssh2"],
});
if (process.platform === "win32") {
  const [src, bin] = await Promise.all([
    stat("scripts/hello.cpp"),
    stat("dist/vaultpull-hello.exe").catch(() => null),
  ]);
  if (!bin || src.mtimeMs > bin.mtimeMs) {
    await promisify(execFile)("cmd.exe", ["/c", "scripts\\build-hello.cmd"]);
  }
}
const { main } = createRequire(import.meta.url)("./package.json");
await Promise.all(
  [
    main,
    "dist/preload.cjs",
    "dist/worker.cjs",
    "dist/ui/index.html",
    ...(process.platform === "win32" ? ["dist/vaultpull-hello.exe"] : []),
  ].map((file) => access(file)),
);

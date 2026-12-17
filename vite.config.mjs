import { createRequire } from "node:module";
const { version } = createRequire(import.meta.url)("./package.json");
export default {
  root: "apps/desktop",
  base: "./",
  define: { __APP_VERSION__: JSON.stringify(version) },
  build: { outDir: "../../dist/ui", emptyOutDir: true },
};

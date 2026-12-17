import ts from "typescript-eslint";
export default ts.config(...ts.configs.recommended, {
  files: ["**/*.cjs"],
  rules: { "@typescript-eslint/no-require-imports": "off" },
});

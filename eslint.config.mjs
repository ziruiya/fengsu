import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // infra/ is a separate CDK package with its own tsconfig (npm --prefix infra run check)
    "infra/**",
    // design/prototypes/* 是独立的 Vite 原型工程（各自 package.json），不进主应用的 lint
    "design/**",
  ]),
]);

export default eslintConfig;

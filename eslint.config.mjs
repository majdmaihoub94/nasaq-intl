import { defineConfig, globalIgnores } from "eslint/config";
import next from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";

/** Keeps the layers apart: see docs/ARCHITECTURE.md. */
const forbid = (files, group, message, ignores = []) => ({
  files, ignores, rules: { "no-restricted-imports": ["error", { patterns: [{ group, message, allowTypeImports: true }] }] },
});

export default defineConfig([
  ...next,
  ...typescript,
  globalIgnores([".next/**", "dist/**", ".local/**", "next-env.d.ts", "playwright-report/**", "test-results/**", "src/server/db/types.ts"]),
  forbid(["src/domain/**"], ["@/server/*", "@/app/*", "@/components/*", "@/worker/*", "next/*", "react"], "The domain layer stays pure."),
  forbid(["src/app/**", "src/components/**"], ["@/server/db/*", "@/server/repositories/*", "@/worker/*"], "The interface goes through services.", ["src/app/api/health/**"]),
  forbid(["src/server/**", "src/worker/**"], ["@/app/*", "@/components/*"], "The server does not depend on the interface."),
  { rules: { "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true }], "no-console": "error" } },
  { files: ["scripts/**", "tests/**", "src/server/log.ts"], rules: { "no-console": "off" } },
]);

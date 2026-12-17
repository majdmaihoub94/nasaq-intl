import { build } from "esbuild";

await build({
  entryPoints: { worker: "src/worker/index.ts", migrate: "scripts/migrate.ts", bootstrap: "scripts/bootstrap-admin.ts" },
  outdir: "dist", outExtension: { ".js": ".mjs" },
  bundle: true, platform: "node", target: "node22", format: "esm", packages: "external", sourcemap: true, logLevel: "info",
});

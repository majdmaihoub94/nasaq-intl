/** Regenerates src/server/db/types.ts from a throwaway database with all migrations applied. */
import { execFileSync } from "node:child_process";
import { startPostgres, temporaryDataDir } from "../tests/support/local-services";

const pg = await startPostgres({ dataDir: await temporaryDataDir("pg-types") });
try {
  execFileSync("npx", [
    "kysely-codegen", "--dialect", "postgres", "--url", pg.url, "--out-file", "src/server/db/types.ts",
    "--default-schema", "public", "--include-pattern", "public.*", "--numeric-parser", "number",
    "--overrides", JSON.stringify({ columns: {
      "customer_segments.emirates": "ArrayType<Emirate>",
      "discovery_campaigns.emirates": "ArrayType<Emirate>",
      "discovery_campaigns.languages": "ArrayType<LanguageCode>",
    } }),
  ], { stdio: "inherit" });
} finally {
  await pg.stop();
}

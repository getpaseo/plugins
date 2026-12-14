// Opens one pull request per plugin whose npm latest is newer than the pinned version.
// Runs from .github/workflows/bump.yml twice daily. Each PR carries the tarball diff for review.
import { join } from "node:path";
import { bumpRecords } from "./lib/bump.ts";
import { categorySlugs, readCategories } from "./lib/categories.ts";
import { createNpmClient } from "./lib/npm.ts";
import { readRecords } from "./lib/record.ts";
import { gh } from "./lib/shell.ts";

const dryRun = process.argv.includes("--dry-run");
const known = categorySlugs(readCategories());
const client = createNpmClient();
const records = readRecords(known);
const openBranches = dryRun
  ? new Set<string>()
  : new Set<string>(
      JSON.parse(
        gh(["pr", "list", "--state", "open", "--json", "headRefName", "--limit", "200"]),
      ).map((pr: { headRefName: string }) => pr.headRefName),
    );

const opened = await bumpRecords({
  client,
  records,
  knownCategories: known,
  openBranches,
  dryRun,
  tmpDir: join(process.cwd(), ".tmp"),
});
console.log(`${opened} bump PR(s) opened`);

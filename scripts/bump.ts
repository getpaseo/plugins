// Opens one pull request per plugin whose npm latest is newer than the pinned version.
// Runs from .github/workflows/bump.yml twice daily. Each PR carries the tarball diff for review.
import { join } from "node:path";
import { BUMP_USAGE, bumpRecords, fetchOpenPullRequests, parseBumpArgs } from "./lib/bump.ts";
import { categorySlugs, readCategories } from "./lib/categories.ts";
import { createNpmClient } from "./lib/npm.ts";
import { readRecords } from "./lib/record.ts";

let options: ReturnType<typeof parseBumpArgs>;
try {
  options = parseBumpArgs(process.argv.slice(2));
} catch (error) {
  console.error((error as Error).message);
  console.error(BUMP_USAGE);
  process.exit(2);
}

if (options.help) {
  console.log(BUMP_USAGE);
  process.exit(0);
}

const known = categorySlugs(readCategories());
const client = createNpmClient();
const records = readRecords(known);
const openPullRequests = options.dryRun ? [] : fetchOpenPullRequests();

const opened = await bumpRecords({
  client,
  records,
  knownCategories: known,
  openPullRequests,
  dryRun: options.dryRun,
  tmpDir: join(process.cwd(), ".tmp"),
});
console.log(`${opened} bump PR(s) opened`);

import { readRegistry } from "./lib/registry.ts";
// Generates dist/: index.json for the list pages and plugins/<id>.json for the detail pages.
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { computePluginHealth, createGitHubEnricher } from "./lib/health.ts";
import { readPluginHistory } from "./lib/history.ts";
import { buildScorecardSummary, type PublishedIndex, resolvePlugin, summarize } from "./lib/listing.ts";
import { createNpmClient } from "./lib/npm.ts";
import { readOverview, readOverviewTranslations } from "./lib/overview.ts";

const DIST = join(process.cwd(), "dist");
const REVIEW_POLICY_URL =
  process.env.REVIEW_POLICY_URL ?? "https://github.com/getpaseo/plugins/blob/main/REVIEW.md";
const { categories, records, featured, problems } = readRegistry(false);
const client = createNpmClient();
const github = createGitHubEnricher({
  token: process.env.SKIP_GITHUB_ENRICHMENT === "1" ? undefined : process.env.GITHUB_TOKEN,
});

rmSync(DIST, { recursive: true, force: true });
mkdirSync(join(DIST, "plugins"), { recursive: true });

// Batch-fetch GitHub repository stats, fundingLinks, and author profiles up front so
// resolvePlugin can apply the full funding waterfall and stay well under CI rate limits.
await github.prefetch({
  repositoryUrls: records.map((record) => record.repository.url),
  logins: records.map((record) => record.id.split("/")[0]),
});

// Bound concurrent requests to package hosts.
const CONCURRENCY = 3;
// One plugin never blocks the registry: a record whose pinned source cannot be fetched or
// resolved is left out of this publish and reported, and the rest still deploy.
const skipped = problems.map(({ id, error }) => ({ id, reason: error.message }));
const details = (
  await mapLimit(records, CONCURRENCY, async (record) => {
    try {
      const repoStats = await github.repo(record.repository.url);
      // Registry content is the import stopgap after the pinned author overview.
      return await resolvePlugin(
        client,
        record,
        readOverview(record.id),
        readOverviewTranslations(record.id),
        repoStats?.fundingLinks,
      );
    } catch (error) {
      skipped.push({ id: record.id, reason: error instanceof Error ? error.message : String(error) });
      return null;
    }
  })
).filter((detail) => detail !== null);
for (const { id, reason } of skipped) {
  // On GitHub Actions the annotation surfaces on the run page, where a green run would otherwise hide it.
  console.warn(`${process.env.GITHUB_ACTIONS ? "::warning::" : ""}Skipped ${id}: ${reason}`);
}
let installs: Record<string, number> = {};
try {
  const response = await fetch(
    process.env.INSTALLS_URL ?? "https://paseo.sh/api/plugins/installs",
    { signal: AbortSignal.timeout(10000) },
  );
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const raw = await response.json();
  if (raw && typeof raw === "object")
    installs = Object.fromEntries(
      Object.entries(raw).filter(([, count]) => Number.isSafeInteger(count) && Number(count) >= 0),
    ) as Record<string, number>;
} catch (error) {
  console.warn(`Installs unavailable: ${String(error)}`);
}

const now = new Date();
await mapLimit(details, CONCURRENCY, async (detail) => {
  if (installs[detail.id] !== undefined) detail.installs = installs[detail.id];
  const history = readPluginHistory(detail.id);
  if (history && history.length > 0) detail.history = history;

  const [repoStats, userProfile] = await Promise.all([
    github.repo(detail.repository.url),
    github.user(detail.author.github),
  ]);
  if (userProfile) {
    if (!detail.author.name && userProfile.name) detail.author.name = userProfile.name;
    if (userProfile.bio) detail.author.bio = userProfile.bio;
    if (userProfile.website) detail.author.website = userProfile.website;
  }

  detail.health = computePluginHealth({
    readme: detail.readme,
    icon: detail.icon,
    media: detail.media,
    license: detail.license,
    requirements: detail.requirements,
    updatedAt: detail.updatedAt,
    installs: detail.installs,
    history: detail.history,
    repo: repoStats,
    now,
  });
  const scorecardSummary = buildScorecardSummary(detail.health, detail.review);
  if (scorecardSummary) detail.scorecardSummary = scorecardSummary;

  mkdirSync(dirname(join(DIST, "plugins", `${detail.id}.json`)), { recursive: true });
  writeFileSync(join(DIST, "plugins", `${detail.id}.json`), `${JSON.stringify(detail, null, 2)}\n`);
});

const publishedIds = new Set(details.map((detail) => detail.id));
const index: PublishedIndex = {
  schemaVersion: 1,
  registry: {
    name: "Paseo plugins",
    url: process.env.REGISTRY_URL ?? "https://plugins.paseo.sh",
    reviewPolicyUrl: REVIEW_POLICY_URL,
  },
  generatedAt: now.toISOString(),
  categories,
  featured: featured.filter((id) => publishedIds.has(id)),
  plugins: details.map(summarize).sort((a, b) => a.id.localeCompare(b.id)),
};
writeFileSync(join(DIST, "index.json"), `${JSON.stringify(index, null, 2)}\n`);
writeFileSync(join(DIST, ".nojekyll"), "");
console.log(`dist/index.json: ${index.plugins.length} plugin(s), ${skipped.length} skipped`);
// An empty result is successful isolation, but must not replace the live directory.
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `publish=${index.plugins.length > 0}\n`);
}
if (!index.plugins.length) console.warn("No plugins resolved; skipping publication and preserving the live registry.");

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next;
        next += 1;
        results[index] = await fn(items[index]);
      }
    }),
  );
  return results;
}

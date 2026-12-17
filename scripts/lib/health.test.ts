import assert from "node:assert/strict";
import test from "node:test";
import { computePluginHealth, createGitHubEnricher } from "./health.ts";

test("computePluginHealth grades active complete plugins excellent and archived repos low", () => {
  const now = new Date("2026-10-10T00:00:00.000Z");

  const active = computePluginHealth({
    readme: "# Fresh Worktrees\nKeeps base branches current.",
    icon: "https://cdn.example.com/icon.png",
    media: ["https://cdn.example.com/1.png", "https://cdn.example.com/2.png"],
    license: "MIT",
    requirements: { paseo: ">=0.8.0" },
    updatedAt: "2026-10-06T00:00:00.000Z",
    installs: 1400,
    history: [
      { label: "2.2.0", kind: "npm", publishedAt: "2026-10-06T00:00:00.000Z" },
      { label: "2.1.0", kind: "npm", publishedAt: "2026-09-20T00:00:00.000Z" },
    ],
    repo: { stars: 128, openIssues: 3, pushedAt: "2026-10-08T00:00:00.000Z", archived: false },
    now,
  });

  assert.equal(active.grade, "excellent");
  assert.deepEqual(
    active.signals.map((s) => s.id),
    ["hygiene", "maintenance", "responsiveness", "adoption"],
  );
  assert.match(active.signals[0].summary, /2 screenshots/);
  assert.match(active.signals[3].summary, /1\.4k installations, 128 stars/);

  const archived = computePluginHealth({
    readme: "# Old",
    media: [],
    updatedAt: "2026-10-09T00:00:00.000Z",
    repo: { stars: 0, openIssues: 0, archived: true },
    now,
  });
  assert.equal(archived.grade, "low");
  assert.match(archived.summary, /archived/i);
});

test("createGitHubEnricher batches GraphQL queries, deduplicates, normalizes fundingLinks, and skips offline", async () => {
  let calls = 0;
  const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
    calls += 1;
    assert.equal(String(url), "https://api.github.com/graphql");
    const body = JSON.parse(String(init?.body ?? "{}")) as { query: string };
    if (body.query.includes("repository(")) {
      return new Response(
        JSON.stringify({
          data: {
            r0: {
              stargazerCount: 42,
              issues: { totalCount: 1 },
              pushedAt: "2026-10-08T00:00:00Z",
              isArchived: false,
              homepageUrl: "https://omerc.dev",
              fundingLinks: [
                { platform: "GITHUB", url: "https://github.com/omercnet" },
                { platform: "KO_FI", url: "https://ko-fi.com/omercnet" },
                { platform: "CUSTOM", url: "https://ifdian.net/a/omercnet" },
              ],
            },
            r1: null,
          },
          errors: [{ type: "NOT_FOUND", message: "Could not resolve to a Repository" }],
        }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({
        data: {
          u0: { name: "Omer", bio: "Builds Paseo plugins", websiteUrl: "omerc.dev" },
          u1: { name: "XRSec", description: "Security tools", websiteUrl: null },
        },
      }),
      { status: 200 },
    );
  }) as typeof fetch;

  const offline = createGitHubEnricher({ fetchImpl });
  await offline.prefetch({
    repositoryUrls: ["https://github.com/omercnet/paseo-plugins"],
    logins: ["omercnet"],
  });
  assert.equal(await offline.repo("https://github.com/omercnet/paseo-plugins"), null);
  assert.equal(await offline.user("omercnet"), null);
  assert.equal(calls, 0);

  const online = createGitHubEnricher({ token: "ghs_test", fetchImpl });
  await online.prefetch({
    repositoryUrls: [
      "https://github.com/omercnet/paseo-plugins/tree/HEAD/fresh-worktrees",
      "https://github.com/omercnet/paseo-plugins/tree/HEAD/pr-radar",
      "https://github.com/missing/repo",
    ],
    logins: ["omercnet", "XRSec", "omercnet"],
  });
  // 1 batched repo query + 1 batched owner query.
  assert.equal(calls, 2);

  const [repoA, repoB, missingRepo] = await Promise.all([
    online.repo("https://github.com/omercnet/paseo-plugins/tree/HEAD/fresh-worktrees"),
    online.repo("https://github.com/omercnet/paseo-plugins/tree/HEAD/pr-radar"),
    online.repo("https://github.com/missing/repo"),
  ]);
  assert.equal(repoA?.stars, 42);
  assert.equal(repoB?.stars, 42);
  assert.equal(missingRepo, null);
  assert.deepEqual(repoA?.fundingLinks, [
    { url: "https://github.com/sponsors/omercnet", platform: "github" },
    { url: "https://ko-fi.com/omercnet", platform: "kofi" },
    { url: "https://ifdian.net/a/omercnet" },
  ]);

  const [user, org] = await Promise.all([online.user("omercnet"), online.user("XRSec")]);
  assert.deepEqual(user, { name: "Omer", bio: "Builds Paseo plugins", website: "https://omerc.dev/" });
  assert.deepEqual(org, { name: "XRSec", bio: "Security tools" });
  // No additional network calls after prefetch.
  assert.equal(calls, 2);
});

test("createGitHubEnricher stops querying after hitting a rate limit", async () => {
  let calls = 0;
  const fetchImpl = (async () => {
    calls += 1;
    return new Response(JSON.stringify({ message: "API rate limit exceeded" }), {
      status: 403,
      headers: { "x-ratelimit-remaining": "0" },
    });
  }) as typeof fetch;

  const enricher = createGitHubEnricher({ token: "ghs_test", fetchImpl });
  assert.equal(await enricher.repo("https://github.com/acme/one"), null);
  assert.equal(await enricher.repo("https://github.com/acme/two"), null);
  assert.equal(await enricher.user("acme"), null);
  assert.equal(calls, 1);
});

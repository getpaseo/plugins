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

test("createGitHubEnricher deduplicates requests and skips when token is absent", async () => {
  let calls = 0;
  const fetchImpl = (async (url: string | URL) => {
    calls += 1;
    const href = String(url);
    if (href.includes("/repos/")) {
      return new Response(
        JSON.stringify({ stargazers_count: 42, open_issues_count: 1, archived: false }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({ name: "Omer", bio: "Builds Paseo plugins", blog: "omerc.dev" }),
      { status: 200 },
    );
  }) as typeof fetch;

  const offline = createGitHubEnricher({ fetchImpl });
  assert.equal(await offline.repo("https://github.com/omercnet/paseo-plugins"), null);
  assert.equal(await offline.user("omercnet"), null);
  assert.equal(calls, 0);

  const online = createGitHubEnricher({ token: "ghs_test", fetchImpl });
  const [repoA, repoB] = await Promise.all([
    online.repo("https://github.com/omercnet/paseo-plugins/tree/HEAD/fresh-worktrees"),
    online.repo("https://github.com/omercnet/paseo-plugins/tree/HEAD/pr-radar"),
  ]);
  assert.equal(repoA?.stars, 42);
  assert.equal(repoB?.stars, 42);
  assert.equal(calls, 1);

  const user = await online.user("omercnet");
  assert.deepEqual(user, { name: "Omer", bio: "Builds Paseo plugins", website: "https://omerc.dev/" });
  assert.equal(calls, 2);
});

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readPluginHistory } from "./history.ts";

function git(cwd: string, args: string[]) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.com",
    },
  }).trim();
}

test("readPluginHistory emits one revision per distinct artifact pin and links merge PRs", () => {
  const dir = mkdtempSync(join(tmpdir(), "paseo-history-"));
  try {
    git(dir, ["init", "-b", "main"]);
    mkdirSync(join(dir, "plugins", "acme"), { recursive: true });
    const file = join(dir, "plugins", "acme", "example.json");

    const base = {
      id: "acme/example",
      repository: { url: "https://github.com/acme/example" },
      categories: ["utils"],
      submittedAt: "2026-09-01T00:00:00Z",
      publishedAt: "2026-09-01T00:00:00Z",
    };

    writeFileSync(
      file,
      JSON.stringify({
        ...base,
        reviewedAt: "2026-09-01T00:00:00Z",
        artifact: {
          kind: "git",
          remote: "https://github.com/acme/example.git",
          commit: "a".repeat(40),
        },
      }),
    );
    git(dir, ["add", "."]);
    git(dir, ["commit", "-m", "Add acme/example (#10)"]);

    // Metadata-only edit should NOT create a duplicate revision.
    writeFileSync(
      file,
      JSON.stringify({
        ...base,
        categories: ["git"],
        reviewedAt: "2026-09-01T00:00:00Z",
        artifact: {
          kind: "git",
          remote: "https://github.com/acme/example.git",
          commit: "a".repeat(40),
        },
      }),
    );
    git(dir, ["add", "."]);
    git(dir, ["commit", "-m", "Recategorize acme/example (#11)"]);

    // Version bump to npm creates a second revision.
    writeFileSync(
      file,
      JSON.stringify({
        ...base,
        reviewedAt: "2026-10-05T12:00:00Z",
        artifact: {
          kind: "npm",
          package: "@acme/example",
          version: "1.2.0",
          resolved: "https://registry.npmjs.org/@acme/example/-/example-1.2.0.tgz",
          integrity: "sha512-abc==",
        },
      }),
    );
    git(dir, ["add", "."]);
    git(dir, ["commit", "-m", "Bump acme/example to 1.2.0 (#42)"]);

    const history = readPluginHistory("acme/example", { cwd: dir });
    assert.equal(history?.length, 2);
    assert.deepEqual(history?.[0], {
      label: "1.2.0",
      kind: "npm",
      version: "1.2.0",
      publishedAt: "2026-10-05T12:00:00.000Z",
      url: "https://www.npmjs.com/package/@acme/example/v/1.2.0",
      reviewUrl: "https://github.com/getpaseo/plugins/pull/42",
    });
    assert.deepEqual(history?.[1], {
      label: "aaaaaaa",
      kind: "git",
      commit: "a".repeat(40),
      publishedAt: "2026-09-01T00:00:00.000Z",
      url: `https://github.com/acme/example/commit/${"a".repeat(40)}`,
      reviewUrl: "https://github.com/getpaseo/plugins/pull/10",
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

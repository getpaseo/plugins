import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { test, type TestContext } from "node:test";
import { serializeRecord, type PluginRecord } from "./record.ts";

const VALID_TIMESTAMP = "2026-04-01T00:00:00Z";

function makeRecord(id: string, commit: string, overrides: Partial<PluginRecord> = {}): PluginRecord {
  const [owner, slug] = id.split("/");
  return {
    id,
    artifact: {
      kind: "git",
      remote: `https://github.com/${owner}/${slug}.git`,
      commit,
    },
    repository: {
      url: `https://github.com/${owner}/${slug}`,
      commit,
    },
    categories: ["utils"],
    submittedAt: VALID_TIMESTAMP,
    submittedBy: owner,
    publishedAt: VALID_TIMESTAMP,
    reviewedAt: VALID_TIMESTAMP,
    ...overrides,
  };
}

function createFixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "registry-validate-changed-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const remote = join(root, "remote");
  const registry = join(root, "registry");

  const runGit = (cwd: string, ...args: string[]) => {
    const result = spawnSync("git", args, { cwd, encoding: "utf8" });
    assert.equal(result.status, 0, `git ${args.join(" ")} failed: ${result.stderr}`);
    return result.stdout.trim();
  };

  mkdirSync(remote);
  runGit(remote, "init", "-q", "-b", "main");
  runGit(remote, "config", "user.name", "Test");
  runGit(remote, "config", "user.email", "test@example.com");
  writeFileSync(join(remote, "paseo-plugin.json"), '{"id":"fixture","name":"Fixture","description":"Test plugin"}');
  writeFileSync(join(remote, "OVERVIEW.md"), "A fixture plugin overview.");
  writeFileSync(join(remote, "index.js"), 'throw new Error("Plugin code must never execute");');
  runGit(remote, "add", ".");
  runGit(remote, "commit", "-qm", "initial");
  const commit = runGit(remote, "rev-parse", "HEAD");

  mkdirSync(join(registry, "plugins/acme"), { recursive: true });
  cpSync(fileURLToPath(new URL("..", import.meta.url)), join(registry, "scripts"), { recursive: true });
  cpSync(fileURLToPath(new URL("../../categories.json", import.meta.url)), join(registry, "categories.json"));
  writeFileSync(join(registry, "featured.json"), "[]\n");
  writeFileSync(join(registry, "README.md"), "# Registry\n");
  writeFileSync(join(registry, ".gitignore"), "*.ignored.md\n");

  const existing = makeRecord("acme/existing", commit);
  // Keep an unchanged record with an unreachable pin on main to prove --changed skips untouched records.
  const unrelated = makeRecord("acme/unrelated", "0".repeat(40));
  writeFileSync(join(registry, "plugins/acme/existing.json"), serializeRecord(existing));
  writeFileSync(join(registry, "plugins/acme/unrelated.json"), serializeRecord(unrelated));

  runGit(registry, "init", "-q", "-b", "main");
  runGit(registry, "config", "user.name", "Test");
  runGit(registry, "config", "user.email", "test@example.com");
  runGit(registry, "add", ".");
  runGit(registry, "commit", "-qm", "base");
  runGit(registry, "update-ref", "refs/remotes/origin/main", "HEAD");

  const env = {
    ...process.env,
    GIT_CONFIG_COUNT: "3",
    GIT_CONFIG_KEY_0: `url.file://${remote}.insteadOf`,
    GIT_CONFIG_VALUE_0: "https://github.com/acme/existing.git",
    GIT_CONFIG_KEY_1: `url.file://${remote}.insteadOf`,
    GIT_CONFIG_VALUE_1: "https://github.com/newowner/fresh.git",
    GIT_CONFIG_KEY_2: `url.file://${remote}.insteadOf`,
    GIT_CONFIG_VALUE_2: "https://github.com/acme/unrelated.git",
  };

  const validateChanged = (...args: string[]) =>
    spawnSync(process.execPath, ["scripts/validate.ts", "--online", "--changed", ...args], {
      cwd: registry,
      env,
      encoding: "utf8",
    });

  return {
    registry,
    env,
    commit,
    existing,
    git: (...args: string[]) => runGit(registry, ...args),
    validateChanged,
  };
}

test("--changed validates unstaged edits and rejects broken unstaged records", (t) => {
  const f = createFixture(t);
  const path = join(f.registry, "plugins/acme/existing.json");

  writeFileSync(path, serializeRecord({ ...f.existing, listing: { name: "Edited Name" } }));
  const valid = f.validateChanged();
  assert.equal(valid.status, 0, valid.stderr);
  assert.match(valid.stdout, /1 record\(s\) match their pinned artifacts, 0 skipped/);

  writeFileSync(path, serializeRecord(makeRecord("acme/existing", "0".repeat(40))));
  const broken = f.validateChanged();
  assert.notEqual(broken.status, 0, "broken unstaged record must fail validation");
  assert.match(broken.stderr, /acme\/existing/);
});

test("--changed validates staged edits and rejects broken staged records", (t) => {
  const f = createFixture(t);
  const path = join(f.registry, "plugins/acme/existing.json");

  writeFileSync(path, serializeRecord({ ...f.existing, listing: { name: "Staged Name" } }));
  f.git("add", "plugins/acme/existing.json");
  const valid = f.validateChanged();
  assert.equal(valid.status, 0, valid.stderr);
  assert.match(valid.stdout, /1 record\(s\) match their pinned artifacts, 0 skipped/);

  writeFileSync(path, serializeRecord(makeRecord("acme/existing", "0".repeat(40))));
  f.git("add", "plugins/acme/existing.json");
  const broken = f.validateChanged();
  assert.notEqual(broken.status, 0, "broken staged record must fail validation");
  assert.match(broken.stderr, /acme\/existing/);
});

test("--changed validates untracked new plugin records and ignores gitignored files", (t) => {
  const f = createFixture(t);

  // Gitignored untracked file under plugins/ must not trigger selection.
  writeFileSync(join(f.registry, "plugins/acme/existing.ignored.md"), "ignored draft");
  const ignored = f.validateChanged();
  assert.equal(ignored.status, 0, ignored.stderr);
  assert.match(ignored.stdout, /0 record\(s\) match their pinned artifacts, 0 skipped/);

  const dir = join(f.registry, "plugins/newowner");
  const path = join(dir, "fresh.json");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path, serializeRecord(makeRecord("newowner/fresh", f.commit)));
  const valid = f.validateChanged();
  assert.equal(valid.status, 0, valid.stderr);
  assert.match(valid.stdout, /1 record\(s\) match their pinned artifacts, 0 skipped/);

  writeFileSync(path, serializeRecord(makeRecord("newowner/fresh", "0".repeat(40))));
  const broken = f.validateChanged();
  assert.notEqual(broken.status, 0, "broken untracked record must fail validation");
  assert.match(broken.stderr, /newowner\/fresh/);
});

test("--changed validates committed edits and deduplicates across commit, index, and working tree", (t) => {
  const f = createFixture(t);
  const recordPath = join(f.registry, "plugins/acme/existing.json");
  const overviewPath = join(f.registry, "plugins/acme/existing.md");

  writeFileSync(recordPath, serializeRecord({ ...f.existing, listing: { name: "Committed Name" } }));
  f.git("add", "plugins/acme/existing.json");
  f.git("commit", "-qm", "update existing");

  // Also stage an overview edit and leave an unstaged record edit for the same plugin.
  writeFileSync(overviewPath, "Staged overview.\n");
  f.git("add", "plugins/acme/existing.md");
  writeFileSync(recordPath, serializeRecord({ ...f.existing, listing: { name: "Unstaged Name" } }));

  const result = f.validateChanged();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /1 record\(s\) match their pinned artifacts, 0 skipped/);
});

test("--changed exits 0 with 0 records when only non-registry files change", (t) => {
  const f = createFixture(t);

  writeFileSync(join(f.registry, "README.md"), "# Updated README\n");
  f.git("add", "README.md");
  f.git("commit", "-qm", "docs update");
  writeFileSync(join(f.registry, "README.md"), "# Staged README\n");
  f.git("add", "README.md");
  writeFileSync(join(f.registry, "README.md"), "# Unstaged README\n");
  writeFileSync(join(f.registry, "notes.txt"), "untracked note\n");

  const result = f.validateChanged();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /0 record\(s\) match their pinned artifacts, 0 skipped/);
});

test("--changed checks HTTP 200 and media content-type on localized override URLs", (t) => {
  const f = createFixture(t);
  const path = join(f.registry, "plugins/acme/existing.json");
  const runInline = (listing: PluginRecord["listing"]) => {
    writeFileSync(path, serializeRecord({ ...f.existing, listing }));
    return spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import { validateRegistry } from "./scripts/lib/validate-registry.ts";
        const request = async (input) => {
          const url = String(input);
          if (url.endsWith("/ok.png")) return new Response(null, { status: 200, headers: { "content-type": "image/png" } });
          if (url.endsWith("/ok.mp4")) return new Response(null, { status: 200, headers: { "content-type": "video/mp4" } });
          if (url.endsWith("/html.png")) return new Response(null, { status: 200, headers: { "content-type": "text/html" } });
          return new Response(null, { status: 404, headers: { "content-type": "image/png" } });
        };
        await validateRegistry({ online: true, changedOnly: true, request });`,
      ],
      { cwd: f.registry, env: f.env, encoding: "utf8" },
    );
  };

  const ok = runInline({
    media: ["https://example.test/ok.png"],
    translations: { "zh-CN": { media: ["https://example.test/ok.mp4"] } },
  });
  assert.equal(ok.status, 0, ok.stderr);

  const badStatus = runInline({
    media: ["https://example.test/ok.png"],
    translations: { "zh-CN": { media: ["https://example.test/missing.png"] } },
  });
  assert.notEqual(badStatus.status, 0);
  assert.match(badStatus.stderr, /translations\.zh-CN\.media.*HTTP 404/);

  const badType = runInline({
    media: ["https://example.test/ok.png"],
    translations: { "zh-CN": { media: ["https://example.test/html.png"] } },
  });
  assert.notEqual(badType.status, 0);
  assert.match(badType.stderr, /translations\.zh-CN\.media.*text\/html/);
});

test("--changed HEAD-checks external HTTPS manifest.media URLs and skips overridden invalid manifest.media", (t) => {
  const f = createFixture(t);
  const manifestPath = join(f.registry, "../remote/paseo-plugin.json");
  const runGit = (cwd: string, ...args: string[]) => {
    const result = spawnSync("git", args, { cwd, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const commitManifest = (manifest: unknown) => {
    writeFileSync(manifestPath, JSON.stringify(manifest));
    runGit(join(f.registry, "../remote"), "add", "paseo-plugin.json");
    runGit(join(f.registry, "../remote"), "commit", "-qm", "update manifest");
    return runGit(join(f.registry, "../remote"), "rev-parse", "HEAD");
  };
  const runInline = (commit: string, listing?: PluginRecord["listing"]) => {
    const path = join(f.registry, "plugins/acme/existing.json");
    writeFileSync(path, serializeRecord({
      ...f.existing,
      artifact: { ...f.existing.artifact, kind: "git", remote: "https://github.com/acme/existing.git", commit },
      repository: { ...f.existing.repository, commit },
      ...(listing ? { listing } : {}),
    }));
    return spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import { validateRegistry } from "./scripts/lib/validate-registry.ts";
        const request = async (input) => {
          const url = String(input);
          if (url.endsWith("/ok.png")) return new Response(null, { status: 200, headers: { "content-type": "image/png" } });
          if (url.endsWith("/octet.png")) return new Response(null, { status: 200, headers: { "content-type": "application/octet-stream" } });
          return new Response(null, { status: 404, headers: { "content-type": "image/png" } });
        };
        await validateRegistry({ online: true, changedOnly: true, request });`,
      ],
      { cwd: f.registry, env: f.env, encoding: "utf8" },
    );
  };

  const okCommit = commitManifest({
    id: "fixture",
    description: "Test plugin",
    media: ["https://example.test/ok.png"],
  });
  assert.equal(runInline(okCommit).status, 0);

  const badHeadCommit = commitManifest({
    id: "fixture",
    description: "Test plugin",
    media: ["https://example.test/octet.png"],
  });
  const badHead = runInline(badHeadCommit);
  assert.notEqual(badHead.status, 0);
  assert.match(badHead.stderr, /media.*application\/octet-stream/);

  const overriddenHead = runInline(badHeadCommit, { media: ["https://example.test/ok.png"] });
  assert.equal(overriddenHead.status, 0, overriddenHead.stderr);

  const badSyntaxCommit = commitManifest({
    id: "fixture",
    description: "Test plugin",
    media: ["https://example.test/bad.svg"],
  });
  const overriddenSyntax = runInline(badSyntaxCommit, { media: [] });
  assert.equal(overriddenSyntax.status, 0, overriddenSyntax.stderr);
});

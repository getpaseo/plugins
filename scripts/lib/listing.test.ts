import assert from "node:assert/strict";
import { test } from "node:test";
import { resolvePlugin } from "./listing.ts";
import type { NpmClient, VersionDoc } from "./npm.ts";
import type { PluginRecord } from "./record.ts";

const doc: VersionDoc = {
  name: "@omercnet/paseo-dracula",
  version: "1.2.0",
  description: "Dracula and Alucard themes.",
  license: "MIT",
  author: { name: "Omer Cohen <omer@example.com>" },
  maintainers: [{ name: "omercnet" }],
  repository: {
    type: "git",
    url: "git+https://github.com/omercnet/paseo-plugins.git",
    directory: "paseo-dracula",
  },
  dist: { integrity: "sha512-abc", tarball: "https://registry.npmjs.org/x.tgz" },
};
const record: PluginRecord = {
  id: "omercnet/dracula",
  artifact: {
    kind: "npm",
    package: doc.name,
    version: doc.version,
    resolved: doc.dist.tarball,
    integrity: doc.dist.integrity,
  },
  repository: {
    url: "https://github.com/omercnet/paseo-plugins/tree/HEAD/paseo-dracula",
    commit: "d7b3e654f364b5be72edf6fd1d914a3750b53082",
  },
  categories: ["themes"],
  submittedAt: "2026-09-17",
  publishedAt: "2026-09-20",
  reviewedAt: "2026-10-03",
};

test("publication preserves author, overview, and review dates", async () => {
  const client: NpmClient = {
    async packument() { return { name: doc.name, "dist-tags": { latest: doc.version }, versions: { [doc.version]: doc }, time: {} }; },
    async file(_name, _version, path) { return path === "paseo-plugin.json" ? '{"id":"dracula","name":"Dracula"}' : null; },
    async files() { return []; },
    async provenance() { return null; },
    async tarball() { throw new Error("Not needed"); },
  };
  const plugin = await resolvePlugin(client, { ...record, repository: { url: record.repository.url } }, "Overview.");
  assert.equal(plugin.name, "Dracula");
  assert.equal(plugin.description, doc.description);
  assert.deepEqual(plugin.author, { npm: "omercnet", name: "Omer Cohen", github: "omercnet" });
  assert.equal(plugin.readme, "Overview.");
  assert.equal(plugin.publishedAt, "2026-09-20T00:00:00.000Z");
  assert.equal(plugin.updatedAt, "2026-10-03T00:00:00.000Z");
  assert.equal(plugin.installs, undefined);
});

test("publication keeps the first listing time when a later review updates the plugin", async () => {
  const client: NpmClient = {
    async packument() { return { name: doc.name, "dist-tags": { latest: doc.version }, versions: { [doc.version]: doc }, time: {} }; },
    async file(_name, _version, path) { return path === "paseo-plugin.json" ? '{"id":"dracula"}' : null; },
    async files() { return []; },
    async provenance() { return null; },
    async tarball() { throw new Error("Not needed"); },
  };
  const plugin = await resolvePlugin(client, {
    ...record, submittedAt: "2026-10-12T09:15:00Z", publishedAt: "2026-10-12T11:42:00Z",
    reviewedAt: "2026-10-14T13:05:30+02:00",
  }, "Overview.");
  assert.equal(plugin.submittedAt, "2026-10-12T09:15:00.000Z");
  assert.equal(plugin.publishedAt, "2026-10-12T11:42:00.000Z");
  assert.equal(plugin.reviewedAt, "2026-10-14T11:05:30.000Z");
  assert.equal(plugin.updatedAt, "2026-10-14T11:05:30.000Z");
});

test("a tagged monorepo artifact is pinned, validated and built through both submission syntaxes", async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, readFileSync, cpSync, rmSync } =
    await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const { run } = await import("./shell.ts");
  const directory = mkdtempSync(join(tmpdir(), "registry-monorepo-test-"));
  const repository = join(directory, "repository");
  const registry = join(directory, "registry");
  const pluginPath = "packages/example";
  try {
    run("git", ["init", "-q", repository]);
    mkdirSync(join(repository, pluginPath), { recursive: true });
    writeFileSync(
      join(repository, pluginPath, "paseo-plugin.json"),
      JSON.stringify({ id: "example", name: "Manifest name", description: "Pinned monorepo example", icon: "assets/icon.png", media: ["assets/demo.mp4", "assets/screen.png"] }),
    );
    mkdirSync(join(repository, pluginPath, "assets"));
    for (const asset of ["icon.png", "demo.mp4", "screen.png"]) writeFileSync(join(repository, pluginPath, "assets", asset), "fixture");
    writeFileSync(join(repository, pluginPath, "OVERVIEW.md"), "Monorepo example overview.\n");
    writeFileSync(join(repository, pluginPath, "README.md"), "Wrong README");
    writeFileSync(
      join(repository, pluginPath, "paseo-listing.json"),
      JSON.stringify({ media: [] }),
    );
    writeFileSync(join(repository, "README.md"), "Wrong root README");
    run("git", ["add", "."], { cwd: repository });
    run(
      "git",
      ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "fixture"],
      { cwd: repository },
    );
    run("git", ["tag", "v1.0.0"], { cwd: repository });
    const commit = run("git", ["rev-parse", "HEAD"], { cwd: repository });
    writeFileSync(join(repository, pluginPath, "OVERVIEW.md"), "Unreviewed HEAD");
    run("git", ["add", "."], { cwd: repository });
    run(
      "git",
      ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "unreleased"],
      { cwd: repository },
    );
    mkdirSync(join(registry, "plugins"), { recursive: true });
    cpSync(fileURLToPath(new URL("..", import.meta.url)), join(registry, "scripts"), {
      recursive: true,
    });
    cpSync(
      fileURLToPath(new URL("../../categories.json", import.meta.url)),
      join(registry, "categories.json"),
    );
    writeFileSync(join(registry, "featured.json"), '["acme/example"]\n');
    const options = {
      cwd: registry,
      env: {
        ...process.env,
        INSTALLS_URL: "data:application/json,%7B%7D",
        GIT_CONFIG_COUNT: "1",
        GIT_CONFIG_KEY_0: `url.file://${repository}.insteadOf`,
        GIT_CONFIG_VALUE_0: "https://github.com/acme/plugins.git",
      },
    };
    // One plugin directory is listed once, so the URL syntax is pinned, read and removed
    // before the shorthand syntax pins the record that stays.
    run(
      process.execPath,
      [
        "scripts/add.ts",
        "https://github.com/acme/plugins#v1.0.0",
        "--plugin-path",
        pluginPath,
        "--id",
        "acme/url-example",
        "--categories",
        "utils",
      ],
      options,
    );
    const fromUrl = JSON.parse(readFileSync(join(registry, "plugins/acme/url-example.json"), "utf8"));
    rmSync(join(registry, "plugins/acme/url-example.json"));
    run(
      process.execPath,
      ["scripts/add.ts", "acme/plugins:packages/example#v1.0.0", "--categories", "utils"],
      options,
    );
    const fromShorthand = JSON.parse(readFileSync(join(registry, "plugins/acme/example.json"), "utf8"));
    assert.deepEqual(fromShorthand.artifact, fromUrl.artifact);
    assert.deepEqual(fromShorthand.repository, fromUrl.repository);
    run("git", ["init", "-q"], options);
    run("git", ["add", "plugins"], options);
    run(
      "git",
      ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "records"],
      options,
    );
    run("git", ["update-ref", "refs/remotes/origin/main", "HEAD"], options);
    assert.match(
      run(process.execPath, ["scripts/validate.ts", "--online"], options),
      /1 record\(s\) match/,
    );
    run(process.execPath, ["scripts/build.ts"], options);
    const index = JSON.parse(readFileSync(join(registry, "dist/index.json"), "utf8"));
    assert.deepEqual(index.featured, ["acme/example"]);
    for (const slug of ["example"]) {
      const detail = JSON.parse(
        readFileSync(join(registry, `dist/plugins/acme/${slug}.json`), "utf8"),
      );
      assert.equal(detail.readme, "Monorepo example overview.\n");
      assert.equal(detail.description, "Pinned monorepo example");
      assert.equal(detail.artifact.pluginPath, pluginPath);
      assert.equal(detail.artifact.commit, commit);
      const base = `https://github.com/acme/plugins/raw/${commit}/${pluginPath}/`;
      assert.equal(detail.name, "Manifest name");
      assert.equal(detail.icon, `${base}assets/icon.png`);
      assert.deepEqual(detail.media, [`${base}assets/demo.mp4`, `${base}assets/screen.png`]);
      const summary = index.plugins.find((item: { id: string }) => item.id === detail.id);
      const { readme, health, review, history, ...expectedSummary } = detail;
      assert.equal(health.grade, "excellent");
      assert.equal(history.length, 1);
      assert.equal(review, undefined);
      assert.deepEqual(summary, expectedSummary);
    }
    const overview = join(registry, "plugins/acme/example.md");
    writeFileSync(overview, "# Example\n\nA curated description.\n");
    run(process.execPath, ["scripts/build.ts"], options);
    assert.equal(
      JSON.parse(readFileSync(join(registry, "dist/plugins/acme/example.json"), "utf8")).readme,
      "Monorepo example overview.\n",
    );
    assert.match(run(process.execPath, ["scripts/validate.ts"], options), /1 record\(s\)/);
    writeFileSync(overview, "An updated curated description.");
    run("git", ["add", "plugins/acme/example.md"], options);
    run(
      "git",
      ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "overview"],
      options,
    );
    assert.match(
      run(process.execPath, ["scripts/validate.ts", "--online", "--changed"], options),
      /1 record\(s\) match/,
    );
    writeFileSync(overview, "A curated description.");
    run("git", ["tag", "-f", "v1.0.0"], { cwd: repository });
    assert.match(
      run(process.execPath, ["scripts/validate.ts", "--online"], options),
      /0 record\(s\) match their pinned artifacts, 1 skipped/,
    );
    assert.throws(
      () => run(process.execPath, ["scripts/validate.ts", "--online", "--changed"], options),
      /Command failed/,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { bumpRecords } from "./bump.ts";
import { createNpmClient, type Packument, type VersionDoc } from "./npm.ts";
import type { PluginRecord } from "./record.ts";

function makeTarball(manifest: unknown, overview = "Plugin overview."): { archive: Buffer; integrity: string } {
  const dir = mkdtempSync(join(tmpdir(), "bump-tarball-"));
  try {
    mkdirSync(join(dir, "package"), { recursive: true });
    writeFileSync(join(dir, "package/paseo-plugin.json"), JSON.stringify(manifest));
    writeFileSync(join(dir, "package/OVERVIEW.md"), overview);
    const archive = execFileSync("tar", ["-czf", "-", "-C", dir, "package"]);
    const integrity = `sha512-${createHash("sha512").update(archive).digest("base64")}`;
    return { archive, integrity };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function makeVersionDoc(name: string, version: string, tarball: string, integrity: string): VersionDoc {
  return {
    name,
    version,
    description: `${name} description`,
    repository: { type: "git", url: "git+https://github.com/acme/example.git" },
    dist: { tarball, integrity },
  };
}

function makeNpmRecord(id: string, pkg: string, version: string, tarball: string, integrity: string): PluginRecord {
  return {
    id,
    artifact: { kind: "npm", package: pkg, version, resolved: tarball, integrity },
    repository: { url: "https://github.com/acme/example" },
    categories: ["utils"],
    submittedAt: "2026-10-01T00:00:00Z",
    publishedAt: "2026-10-01T00:00:00Z",
    reviewedAt: "2026-10-01T00:00:00Z",
  };
}

test("bump skips repinRecord and tarball downloads when an open bump PR branch already exists", async (t: TestContext) => {
  const tmpDir = mkdtempSync(join(tmpdir(), "bump-skip-"));
  t.after(() => rmSync(tmpDir, { recursive: true, force: true }));

  const v1 = makeTarball({ id: "example" });
  const tarballCalls: string[] = [];
  const doc1 = makeVersionDoc("@acme/example", "1.0.0", "https://registry.npmjs.org/@acme/example/-/example-1.0.0.tgz", v1.integrity);
  const doc2 = makeVersionDoc("@acme/example", "1.1.0", "https://registry.npmjs.org/@acme/example/-/example-1.1.0.tgz", v1.integrity);

  const client = createNpmClient(async (input) => {
    const url = String(input);
    if (url === "https://registry.npmjs.org/@acme/example") {
      return Response.json({
        name: "@acme/example",
        "dist-tags": { latest: "1.1.0" },
        versions: { "1.0.0": doc1, "1.1.0": doc2 },
        time: {},
      } satisfies Packument);
    }
    tarballCalls.push(url);
    return new Response("unexpected", { status: 500 });
  });

  const record = makeNpmRecord("acme/example", "@acme/example", "1.0.0", doc1.dist.tarball, v1.integrity);
  const warnings: string[] = [];
  const opened = await bumpRecords({
    client,
    records: [record],
    knownCategories: new Set(["utils"]),
    openBranches: new Set(["bump/acme/example-1.1.0"]),
    dryRun: true,
    tmpDir,
    onWarning: (msg) => warnings.push(msg),
  });

  assert.equal(opened, 0);
  assert.deepEqual(tarballCalls, []);
  assert.deepEqual(warnings, []);
});

test("bump isolates per-plugin failures and continues processing remaining plugins", async (t: TestContext) => {
  const tmpDir = mkdtempSync(join(tmpdir(), "bump-resilience-"));
  t.after(() => rmSync(tmpDir, { recursive: true, force: true }));

  const v1 = makeTarball({ id: "good" }, "v1 overview");
  const v2 = makeTarball({ id: "good" }, "v2 overview");
  const doc1 = makeVersionDoc("@acme/good", "1.0.0", "https://registry.npmjs.org/@acme/good/-/good-1.0.0.tgz", v1.integrity);
  const doc2 = makeVersionDoc("@acme/good", "1.1.0", "https://registry.npmjs.org/@acme/good/-/good-1.1.0.tgz", v2.integrity);

  const client = createNpmClient(async (input) => {
    const url = String(input);
    if (url === "https://registry.npmjs.org/@acme/broken") {
      return new Response("not found", { status: 404 });
    }
    if (url === "https://registry.npmjs.org/@acme/good") {
      return Response.json({
        name: "@acme/good",
        "dist-tags": { latest: "1.1.0" },
        versions: { "1.0.0": doc1, "1.1.0": doc2 },
        time: {},
      } satisfies Packument);
    }
    if (url === doc1.dist.tarball) return new Response(new Uint8Array(v1.archive));
    if (url === doc2.dist.tarball) return new Response(new Uint8Array(v2.archive));
    if (url.startsWith("https://registry.npmjs.org/-/npm/v1/attestations/")) {
      return new Response(null, { status: 404 });
    }
    throw new Error(`Unexpected URL: ${url}`);
  });

  const broken = makeNpmRecord("acme/broken", "@acme/broken", "1.0.0", "https://registry.npmjs.org/@acme/broken/-/broken-1.0.0.tgz", v1.integrity);
  const good = makeNpmRecord("acme/good", "@acme/good", "1.0.0", doc1.dist.tarball, v1.integrity);
  const warnings: string[] = [];
  const published: string[] = [];

  const opened = await bumpRecords({
    client,
    records: [broken, good],
    knownCategories: new Set(["utils"]),
    openBranches: new Set(),
    dryRun: false,
    tmpDir,
    onWarning: (msg) => warnings.push(msg),
    publishBump: async ({ record, version }) => {
      published.push(`${record.id}@${version}`);
    },
  });

  assert.equal(opened, 1);
  assert.deepEqual(published, ["acme/good@1.1.0"]);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /acme\/broken/);
});

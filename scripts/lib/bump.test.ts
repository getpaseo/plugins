import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import {
  bumpRecords,
  fetchOpenPullRequests,
  type OpenPullRequest,
  parseBumpArgs,
  parseBumpBranchVersion,
  parseOpenPullRequestsOutput,
} from "./bump.ts";
import { createNpmClient, type Packument, type VersionDoc } from "./npm.ts";
import { type PluginRecord, serializeRecord } from "./record.ts";
import { run } from "./shell.ts";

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
    openPullRequests: [{ number: 1, headRefName: "bump/acme/example-1.1.0", sameRepo: true }],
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
    openPullRequests: [],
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

test("parseOpenPullRequestsOutput and fetchOpenPullRequests paginate beyond 200 PRs", (t: TestContext) => {
  assert.deepEqual(parseOpenPullRequestsOutput(""), []);

  const many = Array.from({ length: 250 }, (_, index) => ({
    number: index + 1,
    headRefName: `bump/acme/plugin-${index + 1}-1.0.0`,
    url: `https://github.com/getpaseo/plugins/pull/${index + 1}`,
    sameRepo: true,
  }));
  const ndjson = many.map((item) => JSON.stringify(item)).join("\n");
  const parsed = parseOpenPullRequestsOutput(ndjson);
  assert.equal(parsed.length, 250);
  assert.equal(parsed[249].number, 250);
  assert.equal(parsed[249].headRefName, "bump/acme/plugin-250-1.0.0");

  const root = mkdtempSync(join(tmpdir(), "bump-gh-paginate-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, "bin");
  mkdirSync(bin);
  const callsFile = join(root, "gh-calls.jsonl");
  const payloadFile = join(root, "prs.ndjson");
  writeFileSync(payloadFile, ndjson);
  writeFileSync(
    join(bin, "gh"),
    `#!${process.execPath}
const fs = require("node:fs");
fs.appendFileSync(${JSON.stringify(callsFile)}, JSON.stringify(process.argv.slice(2)) + "\\n");
process.stdout.write(fs.readFileSync(${JSON.stringify(payloadFile)}, "utf8"));
`,
    { mode: 0o755 },
  );

  const previousPath = process.env.PATH;
  process.env.PATH = `${bin}:${previousPath ?? ""}`;
  t.after(() => {
    process.env.PATH = previousPath;
  });

  const prs = fetchOpenPullRequests(root);
  assert.equal(prs.length, 250);
  const calls = readFileSync(callsFile, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as string[]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "api");
  assert.ok(calls[0].includes("--paginate"));
  assert.ok(calls[0].some((arg) => arg.includes("pulls?state=open")));
});

test("parseBumpArgs and scripts/bump.ts handle --help/-h cleanly and reject unknown flags without touching git or GitHub", (t: TestContext) => {
  assert.deepEqual(parseBumpArgs([]), { help: false, dryRun: false });
  assert.deepEqual(parseBumpArgs(["--dry-run"]), { help: false, dryRun: true });
  assert.deepEqual(parseBumpArgs(["--help"]), { help: true, dryRun: false });
  assert.deepEqual(parseBumpArgs(["-h"]), { help: true, dryRun: false });
  assert.throws(() => parseBumpArgs(["--bogus"]), /unknown flag/i);
  assert.throws(() => parseBumpArgs(["-x"]), /unknown flag/i);
  assert.throws(() => parseBumpArgs(["--dry-run=nope"]), /--dry-run/);
  assert.throws(() => parseBumpArgs(["acme/example"]), /unexpected argument/i);

  const root = mkdtempSync(join(tmpdir(), "bump-cli-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, "bin");
  mkdirSync(bin);
  const invokedFile = join(root, "invoked.log");
  for (const tool of ["gh", "git"]) {
    writeFileSync(
      join(bin, tool),
      `#!${process.execPath}
const fs = require("node:fs");
fs.appendFileSync(${JSON.stringify(invokedFile)}, ${JSON.stringify(tool)} + " " + JSON.stringify(process.argv.slice(2)) + "\\n");
process.exit(99);
`,
      { mode: 0o755 },
    );
  }
  const repoRoot = fileURLToPath(new URL("../..", import.meta.url));

  for (const helpFlag of ["--help", "-h"]) {
    const result = spawnSync(process.execPath, ["scripts/bump.ts", helpFlag], {
      cwd: repoRoot,
      encoding: "utf8",
      env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ""}` },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /usage:/i);
    assert.match(result.stdout, /--dry-run/);
  }

  for (const badArg of ["--unknown-flag", "-x", "acme/example"]) {
    const result = spawnSync(process.execPath, ["scripts/bump.ts", badArg], {
      cwd: repoRoot,
      encoding: "utf8",
      env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ""}` },
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /usage:/i);
  }

  assert.throws(() => readFileSync(invokedFile, "utf8"), /ENOENT/);
});

test("bump fetches fresh origin/main per plugin, re-reads record, and skips if already >= targetVersion", async (t: TestContext) => {
  const root = mkdtempSync(join(tmpdir(), "bump-fresh-main-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const origin = join(root, "origin.git");
  const registry = join(root, "registry");
  const bin = join(root, "bin");
  const ghCallsFile = join(root, "gh-calls.jsonl");
  mkdirSync(bin);
  run("git", ["init", "--bare", "--initial-branch=main", "-q", origin]);
  run("git", ["clone", "-q", origin, registry]);
  run("git", ["config", "user.name", "Test"], { cwd: registry });
  run("git", ["config", "user.email", "test@example.com"], { cwd: registry });

  const v1 = makeTarball({ id: "example" }, "v1 overview");
  const v2 = makeTarball({ id: "example" }, "v2 overview");
  const doc1 = makeVersionDoc("@acme/example", "1.0.0", "https://registry.npmjs.org/@acme/example/-/example-1.0.0.tgz", v1.integrity);
  const doc2 = makeVersionDoc("@acme/example", "1.1.0", "https://registry.npmjs.org/@acme/example/-/example-1.1.0.tgz", v2.integrity);

  const initialExample = makeNpmRecord("acme/example", "@acme/example", "1.0.0", doc1.dist.tarball, v1.integrity);
  const initialDone = makeNpmRecord("acme/done", "@acme/done", "1.0.0", doc1.dist.tarball, v1.integrity);
  mkdirSync(join(registry, "plugins/acme"), { recursive: true });
  writeFileSync(join(registry, "plugins/acme/example.json"), serializeRecord(initialExample));
  writeFileSync(join(registry, "plugins/acme/done.json"), serializeRecord(initialDone));
  run("git", ["add", "plugins"], { cwd: registry });
  run("git", ["commit", "-qm", "initial"], { cwd: registry });
  run("git", ["branch", "-M", "main"], { cwd: registry });
  run("git", ["push", "-qu", "origin", "main"], { cwd: registry });

  // Simulate another PR landing on origin/main while bump.ts is running:
  // 1) acme/example receives a listing edit (still at 1.0.0)
  // 2) acme/done is already bumped to 1.2.0 (> targetVersion 1.1.0)
  const concurrent = join(root, "concurrent");
  run("git", ["clone", "-b", "main", "-q", origin, concurrent]);
  run("git", ["config", "user.name", "Other"], { cwd: concurrent });
  run("git", ["config", "user.email", "other@example.com"], { cwd: concurrent });
  const updatedExample: PluginRecord = {
    ...initialExample,
    listing: { description: "Edited on main during bump run" },
  };
  const updatedDone: PluginRecord = {
    ...initialDone,
    artifact: {
      kind: "npm",
      package: "@acme/done",
      version: "1.2.0",
      resolved: doc2.dist.tarball,
      integrity: v2.integrity,
    },
  };
  writeFileSync(join(concurrent, "plugins/acme/example.json"), serializeRecord(updatedExample));
  writeFileSync(join(concurrent, "plugins/acme/done.json"), serializeRecord(updatedDone));
  run("git", ["add", "plugins"], { cwd: concurrent });
  run("git", ["commit", "-qm", "concurrent main merge"], { cwd: concurrent });
  run("git", ["push", "-qu", "origin", "main"], { cwd: concurrent });
  const freshMainHead = run("git", ["rev-parse", "HEAD"], { cwd: concurrent });

  writeFileSync(
    join(bin, "gh"),
    `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(ghCallsFile)}, JSON.stringify(args) + "\\n");
if (args[0] === "pr" && args[1] === "create") {
  console.log("https://github.com/getpaseo/plugins/pull/5600");
}
`,
    { mode: 0o755 },
  );

  const previousPath = process.env.PATH;
  process.env.PATH = `${bin}:${previousPath ?? ""}`;
  t.after(() => {
    process.env.PATH = previousPath;
  });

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
    if (url === "https://registry.npmjs.org/@acme/done") {
      return Response.json({
        name: "@acme/done",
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

  const warnings: string[] = [];
  const opened = await bumpRecords({
    client,
    records: [initialExample, initialDone],
    knownCategories: new Set(["utils"]),
    openPullRequests: [{ number: 5500, headRefName: "bump/acme/example-0.9.0", sameRepo: true }],
    dryRun: false,
    tmpDir: join(root, ".tmp"),
    registryRoot: registry,
    validate: async () => "Inline validation passed.",
    onWarning: (msg) => warnings.push(msg),
  });

  assert.equal(opened, 1);
  assert.deepEqual(warnings, []);

  const ghCalls = readFileSync(ghCallsFile, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as string[]);
  assert.equal(ghCalls.length, 2);
  assert.equal(ghCalls[0][0], "pr");
  assert.equal(ghCalls[0][1], "create");
  assert.deepEqual(ghCalls[1], [
    "pr",
    "close",
    "5500",
    "--comment",
    "Superseded by https://github.com/getpaseo/plugins/pull/5600.",
  ]);

  const remoteBumpCommit = run("git", ["ls-remote", origin, "refs/heads/bump/acme/example-1.1.0"], { cwd: root }).split(/\s+/)[0];
  assert.ok(remoteBumpCommit);
  run("git", ["fetch", "-q", "origin", "bump/acme/example-1.1.0"], { cwd: concurrent });
  const fetchedParent = run("git", ["rev-parse", "FETCH_HEAD^"], { cwd: concurrent });
  assert.equal(fetchedParent, freshMainHead);

  const bumpedRecord = JSON.parse(
    run("git", ["show", "FETCH_HEAD:plugins/acme/example.json"], { cwd: concurrent }),
  ) as PluginRecord;
  assert.equal(bumpedRecord.artifact.kind, "npm");
  assert.equal(bumpedRecord.artifact.version, "1.1.0");
  assert.equal(bumpedRecord.listing?.description, "Edited on main during bump run");

  // acme/done was already bumped to 1.2.0 on origin/main, so no branch should be pushed for it.
  assert.equal(run("git", ["ls-remote", origin, "refs/heads/bump/acme/done-1.1.0"], { cwd: root }), "");
});

test("bump skips cleanly when current version is already >= npm latest", async (t: TestContext) => {
  const tmpDir = mkdtempSync(join(tmpdir(), "bump-semver-skip-"));
  t.after(() => rmSync(tmpDir, { recursive: true, force: true }));

  const v1 = makeTarball({ id: "example" });
  const doc1 = makeVersionDoc("@acme/example", "1.1.0", "https://registry.npmjs.org/@acme/example/-/example-1.1.0.tgz", v1.integrity);
  const client = createNpmClient(async (input) => {
    if (String(input) === "https://registry.npmjs.org/@acme/example") {
      return Response.json({
        name: "@acme/example",
        "dist-tags": { latest: "1.1.0" },
        versions: { "1.1.0": doc1 },
        time: {},
      } satisfies Packument);
    }
    throw new Error(`Unexpected URL: ${input}`);
  });

  const record = makeNpmRecord("acme/example", "@acme/example", "1.2.0", doc1.dist.tarball, v1.integrity);
  const published: string[] = [];
  const opened = await bumpRecords({
    client,
    records: [record],
    knownCategories: new Set(["utils"]),
    openPullRequests: [],
    dryRun: false,
    tmpDir,
    publishBump: async ({ branch }) => {
      published.push(branch);
    },
  });

  assert.equal(opened, 0);
  assert.deepEqual(published, []);
});

test("parseBumpBranchVersion matches only the exact plugin id and supersedes only older same-repo PRs", async (t: TestContext) => {
  assert.equal(parseBumpBranchVersion("bump/acme/example-1.0.0", "acme/example"), "1.0.0");
  assert.equal(parseBumpBranchVersion("bump/acme/example-0.1.0-beta.2", "acme/example"), "0.1.0-beta.2");
  assert.equal(parseBumpBranchVersion("bump/acme/example-extra-1.0.0", "acme/example"), null);
  assert.equal(parseBumpBranchVersion("bump/acme/example-2-1.0.0", "acme/example"), null);
  assert.equal(parseBumpBranchVersion("submit/issue-10", "acme/example"), null);

  const tmpDir = mkdtempSync(join(tmpdir(), "bump-supersede-"));
  t.after(() => rmSync(tmpDir, { recursive: true, force: true }));

  const v1 = makeTarball({ id: "example" }, "v1");
  const v2 = makeTarball({ id: "example" }, "v2");
  const doc1 = makeVersionDoc("@acme/example", "1.0.0", "https://registry.npmjs.org/@acme/example/-/example-1.0.0.tgz", v1.integrity);
  const doc2 = makeVersionDoc("@acme/example", "1.2.0", "https://registry.npmjs.org/@acme/example/-/example-1.2.0.tgz", v2.integrity);
  const docSecond1 = makeVersionDoc("@acme/second", "1.0.0", "https://registry.npmjs.org/@acme/second/-/second-1.0.0.tgz", v1.integrity);
  const docSecond2 = makeVersionDoc("@acme/second", "1.1.0", "https://registry.npmjs.org/@acme/second/-/second-1.1.0.tgz", v2.integrity);

  const client = createNpmClient(async (input) => {
    const url = String(input);
    if (url === "https://registry.npmjs.org/@acme/example") {
      return Response.json({
        name: "@acme/example",
        "dist-tags": { latest: "1.2.0" },
        versions: { "1.0.0": doc1, "1.2.0": doc2 },
        time: {},
      } satisfies Packument);
    }
    if (url === "https://registry.npmjs.org/@acme/second") {
      return Response.json({
        name: "@acme/second",
        "dist-tags": { latest: "1.1.0" },
        versions: { "1.0.0": docSecond1, "1.1.0": docSecond2 },
        time: {},
      } satisfies Packument);
    }
    if (url === doc1.dist.tarball || url === docSecond1.dist.tarball) return new Response(new Uint8Array(v1.archive));
    if (url === doc2.dist.tarball || url === docSecond2.dist.tarball) return new Response(new Uint8Array(v2.archive));
    if (url.startsWith("https://registry.npmjs.org/-/npm/v1/attestations/")) {
      return new Response(null, { status: 404 });
    }
    throw new Error(`Unexpected URL: ${url}`);
  });

  const openPullRequests: OpenPullRequest[] = [
    { number: 10, headRefName: "bump/acme/example-1.0.0", sameRepo: true },
    { number: 11, headRefName: "bump/acme/example-1.1.0-rc.1", sameRepo: true },
    { number: 12, headRefName: "bump/acme/example-extra-1.0.0", sameRepo: true },
    { number: 13, headRefName: "bump/acme/example-1.0.5", sameRepo: false },
    { number: 14, headRefName: "bump/acme/example-2.0.0", sameRepo: true },
    { number: 15, headRefName: "submit/issue-15", sameRepo: true },
  ];

  const closed: Array<{ number: number; comment: string }> = [];
  const warnings: string[] = [];

  const opened = await bumpRecords({
    client,
    records: [
      makeNpmRecord("acme/example", "@acme/example", "1.0.0", doc1.dist.tarball, v1.integrity),
      makeNpmRecord("acme/second", "@acme/second", "1.0.0", docSecond1.dist.tarball, v1.integrity),
    ],
    knownCategories: new Set(["utils"]),
    openPullRequests,
    dryRun: false,
    tmpDir,
    onWarning: (msg) => warnings.push(msg),
    publishBump: async ({ record }) =>
      record.id === "acme/example"
        ? "https://github.com/getpaseo/plugins/pull/99"
        : "https://github.com/getpaseo/plugins/pull/100",
    closePullRequest: async (pr, comment) => {
      if (pr.number === 10) {
        throw new Error("simulated close failure");
      }
      closed.push({ number: pr.number, comment });
    },
  });

  assert.equal(opened, 2);
  assert.deepEqual(closed, [
    {
      number: 11,
      comment: "Superseded by https://github.com/getpaseo/plugins/pull/99.",
    },
  ]);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /#10/);
});

test("bump does not close older PRs if publishing the new PR fails", async (t: TestContext) => {
  const tmpDir = mkdtempSync(join(tmpdir(), "bump-publish-fail-"));
  t.after(() => rmSync(tmpDir, { recursive: true, force: true }));

  const v1 = makeTarball({ id: "example" }, "v1");
  const v2 = makeTarball({ id: "example" }, "v2");
  const doc1 = makeVersionDoc("@acme/example", "1.0.0", "https://registry.npmjs.org/@acme/example/-/example-1.0.0.tgz", v1.integrity);
  const doc2 = makeVersionDoc("@acme/example", "1.2.0", "https://registry.npmjs.org/@acme/example/-/example-1.2.0.tgz", v2.integrity);

  const client = createNpmClient(async (input) => {
    const url = String(input);
    if (url === "https://registry.npmjs.org/@acme/example") {
      return Response.json({
        name: "@acme/example",
        "dist-tags": { latest: "1.2.0" },
        versions: { "1.0.0": doc1, "1.2.0": doc2 },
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

  const closed: number[] = [];
  const warnings: string[] = [];

  const opened = await bumpRecords({
    client,
    records: [makeNpmRecord("acme/example", "@acme/example", "1.0.0", doc1.dist.tarball, v1.integrity)],
    knownCategories: new Set(["utils"]),
    openPullRequests: [{ number: 10, headRefName: "bump/acme/example-1.1.0", sameRepo: true }],
    dryRun: false,
    tmpDir,
    onWarning: (msg) => warnings.push(msg),
    publishBump: async () => {
      throw new Error("gh pr create failed");
    },
    closePullRequest: async (pr) => {
      closed.push(pr.number);
    },
  });

  assert.equal(opened, 0);
  assert.deepEqual(closed, []);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /gh pr create failed/);
});

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { bumpBody } from "./bump-message.ts";
import { commitBumpForReview } from "./bump-review.ts";
import { type NpmClient, resolveVersion } from "./npm.ts";
import { repinRecord } from "./pin.ts";
import { parseRecord, type PluginRecord } from "./record.ts";
import { normalizeRepositoryUrl } from "./repository.ts";
import { validateForReview } from "./review.ts";
import { compareSemver, parseSemver } from "./semver.ts";
import { gh, git, run } from "./shell.ts";

export const BUMP_USAGE = "usage: node scripts/bump.ts [--dry-run] [--help]";

export interface BumpCliOptions {
  help: boolean;
  dryRun: boolean;
}

/** Parse and validate CLI flags for scripts/bump.ts, rejecting unknown flags and arguments. */
export function parseBumpArgs(argv: string[]): BumpCliOptions {
  if (argv.includes("--help") || argv.includes("-h")) {
    return { help: true, dryRun: false };
  }
  let dryRun = false;
  for (const arg of argv) {
    if (arg === "--dry-run") {
      dryRun = true;
      continue;
    }
    if (arg.startsWith("--dry-run=")) {
      throw new Error(`--dry-run does not accept a value: ${arg}`);
    }
    if (arg.startsWith("-")) {
      throw new Error(`Unknown flag: ${arg}`);
    }
    throw new Error(`Unexpected argument: ${arg}`);
  }
  return { help: false, dryRun };
}

export interface OpenPullRequest {
  number: number;
  headRefName: string;
  url?: string;
  sameRepo?: boolean;
}

export interface BumpRecordsOptions {
  client: NpmClient;
  records: PluginRecord[];
  knownCategories: Set<string>;
  openPullRequests: OpenPullRequest[];
  dryRun?: boolean;
  tmpDir?: string;
  registryRoot?: string;
  onWarning?: (message: string) => void;
  validate?: () => string | Promise<string>;
  syncBaseRecord?: (record: PluginRecord) => PluginRecord | null | Promise<PluginRecord | null>;
  publishBump?: (input: {
    record: PluginRecord;
    next: PluginRecord;
    version: string;
    diff: string;
    branch: string;
  }) => Promise<string | void>;
  closePullRequest?: (pr: OpenPullRequest, comment: string) => void | Promise<void>;
}

/** Resolve the GitHub owner/repo slug for API calls, even when multiple git remotes exist. */
export function resolveGitHubRepo(cwd?: string): string {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
  try {
    const remoteUrl = git(
      ["remote", "get-url", "origin"],
      { ...(cwd ? { cwd } : {}), stdio: ["ignore", "pipe", "ignore"] },
    );
    const normalized = normalizeRepositoryUrl(remoteUrl);
    if (normalized?.startsWith("https://github.com/")) {
      return normalized.slice("https://github.com/".length);
    }
  } catch {
    // Fall back to gh's repo placeholder when no origin remote is configured.
  }
  return "{owner}/{repo}";
}

/** Parse NDJSON or JSON-array output from paginated open PR queries. */
export function parseOpenPullRequestsOutput(output: string): OpenPullRequest[] {
  const trimmed = output.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[")) {
    const parsed = JSON.parse(trimmed) as unknown;
    if (!Array.isArray(parsed)) return [];
    return (Array.isArray(parsed[0]) ? parsed.flat() : parsed) as OpenPullRequest[];
  }
  return trimmed
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as OpenPullRequest);
}

/** Fetch every open pull request with pagination so >200 PRs never truncate. */
export function fetchOpenPullRequests(cwd?: string): OpenPullRequest[] {
  const repo = resolveGitHubRepo(cwd);
  const output = gh(
    [
      "api",
      "--paginate",
      `repos/${repo}/pulls?state=open&per_page=100`,
      "--jq",
      ".[] | {number, headRefName: .head.ref, url: .html_url, sameRepo: (.head.repo.full_name == .base.repo.full_name)}",
    ],
    cwd ? { cwd } : {},
  );
  return parseOpenPullRequestsOutput(output);
}

/** Extract the target version from a `bump/<id>-<version>` branch matching the exact plugin id. */
export function parseBumpBranchVersion(headRefName: string, id: string): string | null {
  const prefix = `bump/${id}-`;
  if (!headRefName.startsWith(prefix)) return null;
  const version = headRefName.slice(prefix.length);
  return parseSemver(version) ? version : null;
}

function isVersionAtOrAbove(currentVersion: string, targetVersion: string): boolean {
  if (currentVersion === targetVersion) return true;
  const cmp = compareSemver(currentVersion, targetVersion);
  return cmp !== null && cmp >= 0;
}

/** Fetch fresh `origin/main` and read `plugins/<id>.json` from it, or null if absent. */
export function fetchBaseRecord(
  id: string,
  knownCategories: Set<string>,
  registryRoot = process.cwd(),
): PluginRecord | null {
  const options = { cwd: registryRoot };
  git(["fetch", "--quiet", "origin", "+refs/heads/main:refs/remotes/origin/main"], options);
  const path = `plugins/${id}.json`;
  if (!git(["ls-tree", "--name-only", "origin/main", "--", path], options)) {
    return null;
  }
  const raw = JSON.parse(git(["show", `origin/main:${path}`], options));
  return parseRecord(raw, knownCategories);
}

/** Open bump PRs for outdated npm records while isolating per-plugin failures. */
export async function bumpRecords(options: BumpRecordsOptions): Promise<number> {
  const {
    client,
    records,
    knownCategories,
    openPullRequests,
    dryRun = false,
    tmpDir = join(process.cwd(), ".tmp"),
    registryRoot = process.cwd(),
    onWarning = (message) => {
      console.warn(`${process.env.GITHUB_ACTIONS ? "::warning::" : ""}${message}`);
    },
    validate = () => validateForReview({ client }),
  } = options;

  const openBranches = new Set(openPullRequests.map((pr) => pr.headRefName));
  const gitOptions = { cwd: registryRoot };

  const syncBase =
    options.syncBaseRecord ??
    (!dryRun && !options.publishBump
      ? (record: PluginRecord) => fetchBaseRecord(record.id, knownCategories, registryRoot)
      : undefined);

  const publish =
    options.publishBump ??
    (async ({ record, next, version, diff, branch }) => {
      const { note, validation } = await commitBumpForReview({
        client,
        next,
        version,
        validate,
        registryRoot,
      });
      git(["push", "--force", "--set-upstream", "origin", branch], gitOptions);
      const url = gh(
        [
          "pr",
          "create",
          "--title",
          `Bump ${record.id} to ${version}`,
          "--body",
          bumpBody(record, next, diff, note, validation),
          "--head",
          branch,
          "--base",
          "main",
          "--label",
          "bump",
        ],
        gitOptions,
      );
      git(["checkout", "main"], gitOptions);
      return url;
    });

  const closePr =
    options.closePullRequest ??
    (!dryRun && !options.publishBump
      ? (pr: OpenPullRequest, comment: string) => {
          gh(["pr", "close", String(pr.number), "--comment", comment], gitOptions);
        }
      : undefined);

  mkdirSync(join(tmpDir, "diffs"), { recursive: true });
  let opened = 0;

  for (const record of records) {
    const artifact = record.artifact;
    if (artifact.kind !== "npm") continue;
    try {
      const packument = await client.packument(artifact.package);
      const latest = packument["dist-tags"].latest;
      if (!latest || isVersionAtOrAbove(artifact.version, latest)) continue;
      const branch = `bump/${record.id}-${latest}`;
      if (openBranches.has(branch)) continue;

      const current = syncBase ? await syncBase(record) : record;
      if (!current || current.artifact.kind !== "npm") continue;
      if (isVersionAtOrAbove(current.artifact.version, latest)) continue;

      const next = await repinRecord(client, current, latest);
      const diff = await tarballDiff(
        client,
        current,
        resolveVersion(packument, latest).dist.tarball,
        tmpDir,
      );
      parseRecord(next, knownCategories);
      mkdirSync(dirname(join(tmpDir, "diffs", `${record.id}-${latest}.diff`)), { recursive: true });
      writeFileSync(join(tmpDir, "diffs", `${record.id}-${latest}.diff`), diff);
      if (dryRun) {
        console.log(bumpBody(current, next, diff));
        continue;
      }

      const newPrUrl = await publish({ record: current, next, version: latest, diff, branch });
      opened += 1;

      if (closePr) {
        await closeSupersededPullRequests({
          recordId: current.id,
          newVersion: latest,
          branch,
          newPrUrl: typeof newPrUrl === "string" && newPrUrl ? newPrUrl : undefined,
          openPullRequests,
          closePullRequest: closePr,
          onWarning,
        });
      }
    } catch (error) {
      if (!dryRun && !options.publishBump) {
        try {
          git(["checkout", "--force", "main"], gitOptions);
        } catch {
          // Best-effort cleanup if a branch checkout happened before failure.
        }
      }
      const message = error instanceof Error ? error.message : String(error);
      onWarning(`Skipped ${record.id}: ${message}`);
    }
  }
  return opened;
}

async function closeSupersededPullRequests(input: {
  recordId: string;
  newVersion: string;
  branch: string;
  newPrUrl?: string;
  openPullRequests: OpenPullRequest[];
  closePullRequest: (pr: OpenPullRequest, comment: string) => void | Promise<void>;
  onWarning: (message: string) => void;
}): Promise<void> {
  const { recordId, newVersion, branch, newPrUrl, openPullRequests, closePullRequest, onWarning } = input;
  const comment = newPrUrl
    ? `Superseded by ${newPrUrl}.`
    : `Superseded by a newer bump PR (${branch}).`;

  for (const pr of openPullRequests) {
    if (pr.sameRepo === false) continue;
    const prVersion = parseBumpBranchVersion(pr.headRefName, recordId);
    if (!prVersion) continue;
    const cmp = compareSemver(prVersion, newVersion);
    if (cmp === null || cmp >= 0) continue;
    try {
      await closePullRequest(pr, comment);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      onWarning(`Failed to close superseded PR #${pr.number} (${pr.headRefName}): ${message}`);
    }
  }
}

async function tarballDiff(
  client: NpmClient,
  record: PluginRecord,
  nextTarball: string,
  tmpDir: string,
): Promise<string> {
  if (record.artifact.kind !== "npm") throw new Error("Expected npm artifact");
  const current = record.artifact.resolved;
  const dir = mkdtempSync(join(tmpDir, "diff-"));
  mkdirSync(join(dir, "a"), { recursive: true });
  mkdirSync(join(dir, "b"), { recursive: true });
  await client.tarball(current, join(dir, "a.tgz"));
  await client.tarball(nextTarball, join(dir, "b.tgz"));
  run("tar", ["-xzf", join(dir, "a.tgz"), "-C", join(dir, "a")]);
  run("tar", ["-xzf", join(dir, "b.tgz"), "-C", join(dir, "b")]);
  try {
    return run("diff", ["-ruN", "a", "b"], { cwd: dir });
  } catch (error) {
    // diff exits 1 when the trees differ, which is the expected case.
    const stdout = (error as { stdout?: Buffer | string }).stdout;
    if (stdout !== undefined) return stdout.toString().trim();
    throw error;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

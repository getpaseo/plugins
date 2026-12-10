import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { bumpBody } from "./bump-message.ts";
import { commitBumpForReview } from "./bump-review.ts";
import { type NpmClient, resolveVersion } from "./npm.ts";
import { repinRecord } from "./pin.ts";
import { parseRecord, type PluginRecord } from "./record.ts";
import { validateForReview } from "./review.ts";
import { gh, git, run } from "./shell.ts";

export interface BumpRecordsOptions {
  client: NpmClient;
  records: PluginRecord[];
  knownCategories: Set<string>;
  openBranches: Set<string>;
  dryRun?: boolean;
  tmpDir?: string;
  onWarning?: (message: string) => void;
  publishBump?: (input: {
    record: PluginRecord;
    next: PluginRecord;
    version: string;
    diff: string;
    branch: string;
  }) => Promise<void>;
}

/** Open bump PRs for outdated npm records while isolating per-plugin failures. */
export async function bumpRecords(options: BumpRecordsOptions): Promise<number> {
  const {
    client,
    records,
    knownCategories,
    openBranches,
    dryRun = false,
    tmpDir = join(process.cwd(), ".tmp"),
    onWarning = (message) => {
      console.warn(`${process.env.GITHUB_ACTIONS ? "::warning::" : ""}${message}`);
    },
  } = options;

  const publish =
    options.publishBump ??
    (async ({ record, next, version, diff, branch }) => {
      const { note, validation } = await commitBumpForReview({
        client,
        next,
        version,
        validate: () => validateForReview({ client }),
      });
      git(["push", "--force", "--set-upstream", "origin", branch]);
      gh([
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
      ]);
      git(["checkout", "main"]);
    });

  mkdirSync(join(tmpDir, "diffs"), { recursive: true });
  let opened = 0;

  for (const record of records) {
    const artifact = record.artifact;
    if (artifact.kind !== "npm") continue;
    try {
      const packument = await client.packument(artifact.package);
      const latest = packument["dist-tags"].latest;
      if (latest === artifact.version) continue;
      const branch = `bump/${record.id}-${latest}`;
      if (openBranches.has(branch)) continue;
      const next = await repinRecord(client, record, latest);
      const diff = await tarballDiff(
        client,
        record,
        resolveVersion(packument, latest).dist.tarball,
        tmpDir,
      );
      parseRecord(next, knownCategories);
      mkdirSync(dirname(join(tmpDir, "diffs", `${record.id}-${latest}.diff`)), { recursive: true });
      writeFileSync(join(tmpDir, "diffs", `${record.id}-${latest}.diff`), diff);
      if (dryRun) {
        console.log(bumpBody(record, next, diff));
        continue;
      }
      await publish({ record, next, version: latest, diff, branch });
      opened += 1;
    } catch (error) {
      if (!dryRun && !options.publishBump) {
        try {
          git(["checkout", "--force", "main"]);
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

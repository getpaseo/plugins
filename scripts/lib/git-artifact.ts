import { AuthorError } from "./problems.ts";
import { mkdtempSync, readFileSync, existsSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, relative } from "node:path";
import { run } from "./shell.ts";
import type { PluginRecord } from "./record.ts";
import { parseArtifact } from "./record.ts";
import { deriveId } from "./id.ts";
import { parseSubmissionSource } from "./submission-source.ts";
import { recordTime } from "./dates.ts";

export function withGitArtifact<T>(record: Pick<PluginRecord, "artifact">, consume: (directory: string) => T): T {
  const artifact = record.artifact;
  if (artifact.kind !== "git") throw new Error("Expected git artifact");
  return withCheckout(artifact, consume);
}

function withCheckout<T>(
  artifact: { remote: string; commit: string; pluginPath?: string; tag?: string },
  consume: (directory: string) => T,
): T {
  const directory = mkdtempSync(join(tmpdir(), "paseo-registry-"));
  try {
    run("git", [
      "clone",
      "--quiet",
      "--no-checkout",
      "--no-recurse-submodules",
      "--",
      artifact.remote,
      directory,
    ]);
    if (run("git", ["cat-file", "-t", artifact.commit], { cwd: directory }) !== "commit")
      throw new Error("Pin must name a Git commit");
    const reachable = run("git", [
      "for-each-ref", `--contains=${artifact.commit}`, "--format=%(refname)",
      "refs/remotes", "refs/tags",
    ], { cwd: directory });
    if (!reachable) throw new Error("Pinned commit is not reachable on the declared remote");
    if (artifact.tag) {
      const commit = run("git", ["rev-parse", `refs/tags/${artifact.tag}^{commit}`], {
        cwd: directory,
      }).trim();
      if (commit !== artifact.commit) throw new Error("tag no longer matches reviewed commit");
    }
    run("git", ["checkout", "--quiet", "--detach", artifact.commit], { cwd: directory });
    const path = resolve(directory, artifact.pluginPath ?? ".");
    if (!existsSync(path)) throw new AuthorError(`The release has no plugin directory at ${artifact.pluginPath}. Correct the folder in Source or publish a release containing it.`);
    const plugin = realpathSync(path);
    // Compare real paths: on macOS the temp folder is itself a symlink (/var -> /private/var).
    if (relative(realpathSync(directory), plugin).startsWith(".."))
      throw new AuthorError("The plugin directory points outside the repository. Replace the directory link with the plugin files and publish a new release.");
    const manifest = readOptional(plugin, "paseo-plugin.json");
    if (manifest === null) throw new AuthorError("The release does not contain paseo-plugin.json in the plugin directory. Add the manifest and publish a new release, or correct the folder in Source.");
    try { JSON.parse(manifest); }
    catch { throw new AuthorError("paseo-plugin.json is not valid JSON. Fix the file and publish a new release."); }
    return consume(plugin);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/** Resolve a remote repository's default branch commit (`HEAD`). Intake never calls this. */
function resolveDefaultBranch(remote: string): { commit: string } {
  const output = run("git", ["ls-remote", "--", remote, "HEAD"]);
  const commit = output
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split("\t"))
    .find(([, name]) => name === "HEAD")?.[0];
  if (!commit) throw new AuthorError(`Default branch HEAD was not found in ${remote}.`);
  return { commit };
}

/** Resolve a reviewer's selected ref. Intake never calls this. */
function resolveGitRef(remote: string, ref: string): { commit: string; tag?: string } {
  if (/^[0-9a-f]{40}$/.test(ref)) return { commit: ref };
  const branch = ref.startsWith("refs/heads/") ? ref : `refs/heads/${ref}`;
  const tag = ref.startsWith("refs/tags/") ? ref : `refs/tags/${ref}`;
  const output = run("git", ["ls-remote", "--", remote, branch, tag, `${tag}^{}`]);
  const refs = new Map(output.split("\n").filter(Boolean).map((line) => {
    const [commit, name] = line.split("\t");
    return [name, commit];
  }));
  const commit = refs.get(branch) ?? refs.get(`${tag}^{}`) ?? refs.get(tag);
  if (!commit) throw new AuthorError(`Git reference ${ref} was not found in ${remote}.`);
  return { commit, ...(!refs.has(branch) ? { tag: tag.slice("refs/tags/".length) } : {}) };
}

export function gitRecordId(remoteUrl: string, pluginPath?: string, slug?: string): string {
  const match = /^https:\/\/github\.com\/([a-zA-Z0-9-]+)\/([\w.-]+)$/.exec(remoteUrl);
  if (!match) throw new Error("Use a GitHub repository URL");
  const owner = match[1].toLowerCase();
  if (slug?.includes("/") && !slug.startsWith(`${owner}/`))
    throw new Error("ID owner must match repository owner");
  const resolvedSlug =
    slug?.split("/").at(-1) ??
    deriveId(pluginPath?.split("/").at(-1) ?? match[2].toLowerCase());
  return `${owner}/${resolvedSlug}`;
}

export function pinGit(input: {
  source: string;
  slug?: string;
  pluginPath?: string;
  categories: string[];
  submittedBy?: string;
  commit?: string;
  ref?: string;
  submittedAt?: string;
  publishedAt?: string;
  now?: string;
  listing?: PluginRecord["listing"];
}): PluginRecord {
  const source = parseSubmissionSource(input.source);
  if (source.kind !== "git") throw new Error("Use a GitHub repository source");
  if (source.pluginPath && input.pluginPath && source.pluginPath !== input.pluginPath)
    throw new Error("Conflicting plugin paths");
  const pluginPath = source.pluginPath ?? input.pluginPath;
  const remote = source.source;
  const id = gitRecordId(remote, pluginPath, input.slug);
  const selectedRef = input.ref ?? source.ref;
  const pin = input.commit !== undefined
    ? { commit: input.commit }
    : selectedRef !== undefined
      ? resolveGitRef(`${remote}.git`, selectedRef)
      : resolveDefaultBranch(`${remote}.git`);
  const artifact = parseArtifact({
    kind: "git",
    remote: `${remote}.git`,
    ...pin,
    pluginPath,
  });
  const now = input.now ?? recordTime();
  const record: PluginRecord = {
    id,
    artifact,
    repository: { url: remote, commit: pin.commit },
    categories: input.categories,
    submittedAt: input.submittedAt ?? now,
    ...(input.submittedBy ? { submittedBy: input.submittedBy } : {}),
    publishedAt: input.publishedAt ?? now,
    reviewedAt: now,
    ...(input.listing ? { listing: input.listing } : {}),
  };
  withGitArtifact(record, () => undefined);
  return record;
}

export function readOptional(directory: string, name: string): string | null {
  const file = resolve(directory, name);
  if (relative(directory, file).startsWith(".."))
    throw new Error("Listing file escapes plugin directory");
  if (!existsSync(file)) return null;
  if (relative(realpathSync(directory), realpathSync(file)).startsWith(".."))
    throw new Error("Listing file escapes plugin directory");
  return readFileSync(file, "utf8");
}

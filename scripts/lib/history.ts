import { execFileSync } from "node:child_process";
import { parseHttpsUrl, type PluginArtifact, type PluginRecord } from "./record.ts";

export interface PluginRevision {
  label: string;
  kind: string;
  version?: string;
  commit?: string;
  tag?: string;
  publishedAt: string;
  url?: string;
  reviewUrl?: string;
}

export interface HistoryOptions {
  cwd?: string;
  registryRepo?: string;
}

const DEFAULT_REGISTRY_REPO = "getpaseo/plugins";
const PR_SUBJECT_PATTERN = /\(#(\d+)\)\s*$/;

function artifactIdentity(artifact: PluginArtifact): string {
  if (artifact.kind === "npm") return `npm:${artifact.package}@${artifact.version}`;
  return `git:${artifact.remote}@${artifact.commit}${artifact.tag ? `#${artifact.tag}` : ""}`;
}

function githubRepoRoot(url: string): string | undefined {
  const match = /^https:\/\/github\.com\/([^/]+\/[^/]+)/i.exec(url.replace(/\.git$/, ""));
  return match ? `https://github.com/${match[1]}` : undefined;
}

function revisionFromRecord(
  record: Pick<PluginRecord, "artifact" | "repository" | "reviewedAt" | "review">,
  fallbackDate: string,
  prUrl?: string,
): PluginRevision {
  const publishedAt = toIsoDate(record.reviewedAt) ?? fallbackDate;
  const reviewUrl = parseHttpsUrl(record.review?.reviewUrl) ?? prUrl;
  const artifact = record.artifact;

  if (artifact.kind === "npm") {
    return {
      label: artifact.version,
      kind: "npm",
      version: artifact.version,
      ...(record.repository.commit ? { commit: record.repository.commit } : {}),
      publishedAt,
      url: `https://www.npmjs.com/package/${artifact.package}/v/${artifact.version}`,
      ...(reviewUrl ? { reviewUrl } : {}),
    };
  }

  const repoRoot = githubRepoRoot(artifact.remote) ?? githubRepoRoot(record.repository.url);
  const url = repoRoot
    ? artifact.tag
      ? `${repoRoot}/releases/tag/${encodeURIComponent(artifact.tag)}`
      : `${repoRoot}/commit/${artifact.commit}`
    : parseHttpsUrl(record.repository.url);

  return {
    label: artifact.tag ?? artifact.commit.slice(0, 7),
    kind: "git",
    commit: artifact.commit,
    ...(artifact.tag ? { tag: artifact.tag } : {}),
    publishedAt,
    ...(url ? { url } : {}),
    ...(reviewUrl ? { reviewUrl } : {}),
  };
}

function toIsoDate(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? undefined : new Date(parsed).toISOString();
}

function prUrlFromSubject(subject: string, registryRepo: string): string | undefined {
  const match = PR_SUBJECT_PATTERN.exec(subject.trim());
  return match ? `https://github.com/${registryRepo}/pull/${match[1]}` : undefined;
}

/**
 * Reads published artifact revisions for `id` from the registry's git history, newest first.
 * Commits that edit only metadata (categories, media, overview) without changing the artifact pin
 * are skipped so each row corresponds to a distinct published artifact.
 */
export function readPluginHistory(
  id: string,
  options: HistoryOptions = {},
): PluginRevision[] | undefined {
  const cwd = options.cwd ?? process.cwd();
  const registryRepo = options.registryRepo ?? DEFAULT_REGISTRY_REPO;
  const relPath = `plugins/${id}.json`;

  let logOutput: string;
  try {
    logOutput = execFileSync(
      "git",
      ["log", "--follow", "--format=%H%x1f%aI%x1f%s", "--", relPath],
      { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
  } catch {
    return undefined;
  }
  if (!logOutput) return undefined;

  const commits = logOutput
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [sha, date, ...rest] = line.split("\x1f");
      return { sha, date, subject: rest.join("\x1f") };
    });

  // Walk oldest -> newest so the first commit that introduced each artifact pin records its date & PR.
  const revisions: PluginRevision[] = [];
  let lastKey: string | undefined;

  for (const commit of [...commits].reverse()) {
    let raw: string;
    try {
      raw = execFileSync("git", ["show", `${commit.sha}:${relPath}`], {
        cwd,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
    } catch {
      continue;
    }
    let parsed: Partial<PluginRecord>;
    try {
      parsed = JSON.parse(raw) as Partial<PluginRecord>;
    } catch {
      continue;
    }
    if (!parsed.artifact || !parsed.repository?.url) continue;
    const key = artifactIdentity(parsed.artifact);
    if (key === lastKey) continue;
    lastKey = key;
    revisions.push(
      revisionFromRecord(
        parsed as Pick<PluginRecord, "artifact" | "repository" | "reviewedAt" | "review">,
        toIsoDate(commit.date) ?? commit.date,
        prUrlFromSubject(commit.subject, registryRepo),
      ),
    );
  }

  return revisions.length > 0 ? revisions.reverse() : undefined;
}

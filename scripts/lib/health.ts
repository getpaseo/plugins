import { parseGitHubFundingLinks, type RawGitHubFundingLink } from "./funding.ts";
import type { PluginRevision } from "./history.ts";
import { parseHttpsUrl, type PluginFundingLink, type PluginRequirementsSummary } from "./record.ts";

export type PluginHealthGrade = "excellent" | "good" | "fair" | "low";

export interface PluginHealthSignal {
  id: string;
  label?: string;
  summary: string;
}

export interface PluginHealth {
  grade: PluginHealthGrade;
  summary: string;
  signals: PluginHealthSignal[];
}

export interface GitHubRepoStats {
  stars: number;
  openIssues: number;
  pushedAt?: string;
  archived: boolean;
  homepage?: string;
  fundingLinks?: PluginFundingLink[];
}

export interface GitHubUserProfile {
  name?: string;
  bio?: string;
  website?: string;
}

export interface GitHubEnricher {
  prefetch(input: { repositoryUrls?: readonly string[]; logins?: readonly string[] }): Promise<void>;
  repo(repositoryUrl: string): Promise<GitHubRepoStats | null>;
  user(login: string): Promise<GitHubUserProfile | null>;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const USER_AGENT = "paseo-plugins-registry";
const GITHUB_GRAPHQL_URL = "https://api.github.com/graphql";
const REPO_BATCH_SIZE = 40;
const OWNER_BATCH_SIZE = 50;
const SAFE_SLUG_SEGMENT = /^[\w.-]+$/;

interface GraphQLRepoNode {
  stargazerCount?: number;
  issues?: { totalCount?: number } | null;
  pushedAt?: string | null;
  isArchived?: boolean;
  homepageUrl?: string | null;
  fundingLinks?: RawGitHubFundingLink[] | null;
}

interface GraphQLOwnerNode {
  name?: string | null;
  bio?: string | null;
  description?: string | null;
  websiteUrl?: string | null;
}

interface GraphQLResponse {
  data?: Record<string, unknown> | null;
  errors?: Array<{ type?: string; message?: string }>;
}

export function parseGitHubRepoSlug(repositoryUrl: string): string | undefined {
  const match = /^https:\/\/github\.com\/([^/]+)\/([^/]+)/i.exec(repositoryUrl);
  if (!match) return undefined;
  const owner = match[1];
  const name = match[2].replace(/\.git$/i, "");
  if (!SAFE_SLUG_SEGMENT.test(owner) || !SAFE_SLUG_SEGMENT.test(name)) return undefined;
  return `${owner}/${name}`;
}

function parseRepoNode(node: GraphQLRepoNode | null | undefined): GitHubRepoStats | null {
  if (!node || typeof node.stargazerCount !== "number") return null;
  const homepage = parseHttpsUrl(node.homepageUrl ?? undefined);
  const fundingLinks = parseGitHubFundingLinks(node.fundingLinks);
  return {
    stars: node.stargazerCount,
    openIssues: typeof node.issues?.totalCount === "number" ? node.issues.totalCount : 0,
    ...(typeof node.pushedAt === "string" ? { pushedAt: node.pushedAt } : {}),
    archived: node.isArchived === true,
    ...(homepage ? { homepage } : {}),
    ...(fundingLinks ? { fundingLinks } : {}),
  };
}

function parseOwnerNode(node: GraphQLOwnerNode | null | undefined): GitHubUserProfile | null {
  if (!node) return null;
  const website = parseWebsite(node.websiteUrl ?? undefined);
  const rawBio = node.bio ?? node.description;
  const bio = typeof rawBio === "string" && rawBio.trim() ? rawBio.trim() : undefined;
  const name = typeof node.name === "string" && node.name.trim() ? node.name.trim() : undefined;
  return {
    ...(name ? { name } : {}),
    ...(bio ? { bio } : {}),
    ...(website ? { website } : {}),
  };
}

/**
 * Deduplicated, batched GitHub GraphQL metadata fetcher for build-time enrichment.
 * Skips network calls when `token` is absent so local offline builds stay fast and never rate-limit.
 */
export function createGitHubEnricher(options: {
  token?: string;
  fetchImpl?: typeof fetch;
} = {}): GitHubEnricher {
  const token = options.token?.trim();
  const fetchImpl = options.fetchImpl ?? fetch;
  const repos = new Map<string, Promise<GitHubRepoStats | null>>();
  const users = new Map<string, Promise<GitHubUserProfile | null>>();
  let rateLimited = false;

  async function postGraphQL(query: string): Promise<Record<string, unknown> | null> {
    if (!token || rateLimited) return null;
    try {
      const response = await fetchImpl(GITHUB_GRAPHQL_URL, {
        method: "POST",
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "User-Agent": USER_AGENT,
        },
        body: JSON.stringify({ query }),
        signal: AbortSignal.timeout(15_000),
      });
      if (
        response.status === 429 ||
        (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0")
      ) {
        rateLimited = true;
        return null;
      }
      if (!response.ok) return null;
      const payload = (await response.json()) as GraphQLResponse;
      if (payload.errors?.some((error) => error.type === "RATE_LIMITED")) {
        rateLimited = true;
      }
      return payload.data ?? null;
    } catch {
      return null;
    }
  }

  async function fetchRepoBatch(slugs: string[]): Promise<Map<string, GitHubRepoStats | null>> {
    const results = new Map<string, GitHubRepoStats | null>();
    if (slugs.length === 0) return results;
    const fields = slugs.map((slug, index) => {
      const [owner, name] = slug.split("/");
      return `r${index}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) { stargazerCount issues(states: OPEN) { totalCount } pushedAt isArchived homepageUrl fundingLinks { platform url } }`;
    });
    const data = await postGraphQL(`query { ${fields.join(" ")} }`);
    for (let index = 0; index < slugs.length; index += 1) {
      const node = data?.[`r${index}`] as GraphQLRepoNode | null | undefined;
      results.set(slugs[index].toLowerCase(), parseRepoNode(node));
    }
    return results;
  }

  async function fetchOwnerBatch(logins: string[]): Promise<Map<string, GitHubUserProfile | null>> {
    const results = new Map<string, GitHubUserProfile | null>();
    if (logins.length === 0) return results;
    const fields = logins.map(
      (login, index) =>
        `u${index}: repositoryOwner(login: ${JSON.stringify(login)}) { ... on User { name bio websiteUrl } ... on Organization { name description websiteUrl } }`,
    );
    const data = await postGraphQL(`query { ${fields.join(" ")} }`);
    for (let index = 0; index < logins.length; index += 1) {
      const node = data?.[`u${index}`] as GraphQLOwnerNode | null | undefined;
      results.set(logins[index].toLowerCase(), parseOwnerNode(node));
    }
    return results;
  }

  return {
    async prefetch({ repositoryUrls = [], logins = [] }) {
      if (!token || rateLimited) return;
      const pendingRepos = new Map<string, string>();
      for (const url of repositoryUrls) {
        const slug = parseGitHubRepoSlug(url);
        if (!slug) continue;
        const key = slug.toLowerCase();
        if (!repos.has(key) && !pendingRepos.has(key)) pendingRepos.set(key, slug);
      }
      const pendingOwners = new Map<string, string>();
      for (const login of logins) {
        if (!login || !SAFE_SLUG_SEGMENT.test(login)) continue;
        const key = login.toLowerCase();
        if (!users.has(key) && !pendingOwners.has(key)) pendingOwners.set(key, login);
      }

      const repoSlugs = [...pendingRepos.values()];
      for (let i = 0; i < repoSlugs.length; i += REPO_BATCH_SIZE) {
        const chunk = repoSlugs.slice(i, i + REPO_BATCH_SIZE);
        const batchPromise = fetchRepoBatch(chunk);
        for (const slug of chunk) {
          const key = slug.toLowerCase();
          repos.set(
            key,
            batchPromise.then((map) => map.get(key) ?? null),
          );
        }
        await batchPromise;
        if (rateLimited) break;
      }

      const ownerLogins = [...pendingOwners.values()];
      for (let i = 0; i < ownerLogins.length; i += OWNER_BATCH_SIZE) {
        if (rateLimited) break;
        const chunk = ownerLogins.slice(i, i + OWNER_BATCH_SIZE);
        const batchPromise = fetchOwnerBatch(chunk);
        for (const login of chunk) {
          const key = login.toLowerCase();
          users.set(
            key,
            batchPromise.then((map) => map.get(key) ?? null),
          );
        }
        await batchPromise;
      }
    },

    repo(repositoryUrl) {
      const slug = parseGitHubRepoSlug(repositoryUrl);
      if (!slug || !token) return Promise.resolve(null);
      const key = slug.toLowerCase();
      if (!repos.has(key)) {
        repos.set(
          key,
          fetchRepoBatch([slug]).then((map) => map.get(key) ?? null),
        );
      }
      return repos.get(key)!;
    },

    user(login) {
      if (!login || !token || !SAFE_SLUG_SEGMENT.test(login)) return Promise.resolve(null);
      const key = login.toLowerCase();
      if (!users.has(key)) {
        users.set(
          key,
          fetchOwnerBatch([login]).then((map) => map.get(key) ?? null),
        );
      }
      return users.get(key)!;
    },
  };
}

function parseWebsite(raw: string | undefined): string | undefined {
  if (!raw || !raw.trim()) return undefined;
  const trimmed = raw.trim();
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return parseHttpsUrl(candidate);
}

export interface ComputeHealthInput {
  readme: string;
  icon?: string;
  media: readonly string[];
  license?: string;
  requirements?: PluginRequirementsSummary;
  updatedAt: string;
  installs?: number;
  history?: readonly PluginRevision[];
  repo?: GitHubRepoStats | null;
  now?: Date;
}

function formatAge(days: number): string {
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  return `${Math.round(days / 30)} months ago`;
}

function formatCompactCount(count: number): string {
  if (count < 1000) return String(count);
  const k = count / 1000;
  return `${k % 1 === 0 ? k.toFixed(0) : k.toFixed(1)}k`;
}

function daysSince(iso: string | undefined, nowMs: number): number | undefined {
  if (!iso) return undefined;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return undefined;
  return Math.max(0, Math.floor((nowMs - ts) / DAY_MS));
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}

/** Computes factual Health signals and an overall 4-tier maintenance grade for one plugin. */
export function computePluginHealth(input: ComputeHealthInput): PluginHealth {
  const nowMs = (input.now ?? new Date()).getTime();
  const signals: PluginHealthSignal[] = [];

  // 1. Hygiene
  const present: string[] = [];
  if (input.readme.trim().length > 0) present.push("Overview");
  if (input.icon) present.push("icon");
  if (input.media.length === 1) present.push("1 screenshot");
  else if (input.media.length > 1) present.push(`${input.media.length} screenshots`);
  if (input.license) present.push(`${input.license} license`);
  if (input.requirements?.paseo) present.push("Paseo version requirement");

  const hygieneScore =
    (input.readme.trim().length > 0 ? 1 : 0) +
    (input.icon ? 1 : 0) +
    (input.media.length > 0 ? 1 : 0) +
    (input.license ? 1 : 0) +
    (input.requirements?.paseo ? 1 : 0);

  signals.push({
    id: "hygiene",
    summary:
      present.length > 0 ? `${joinList(present)} present.` : "Minimal listing metadata present.",
  });

  // 2. Maintenance
  const updateAge = daysSince(input.updatedAt, nowMs);
  const pushAge = daysSince(input.repo?.pushedAt, nowMs);
  const freshestAge =
    pushAge !== undefined && updateAge !== undefined
      ? Math.min(pushAge, updateAge)
      : (pushAge ?? updateAge);
  const revisionCount = input.history?.length ?? 1;

  const maintParts: string[] = [];
  if (input.repo?.archived) {
    maintParts.push("Source repository is archived.");
  }
  if (pushAge !== undefined) {
    maintParts.push(`Last repository push ${formatAge(pushAge)}.`);
  }
  if (updateAge !== undefined) {
    maintParts.push(`Last registry update ${formatAge(updateAge)}.`);
  }
  if (revisionCount > 1) {
    maintParts.push(`${revisionCount} published revisions.`);
  }
  signals.push({
    id: "maintenance",
    summary: maintParts.join(" ") || "Published in the registry.",
  });

  // 3. Responsiveness (only when GitHub repo metadata is available)
  if (input.repo) {
    signals.push({
      id: "responsiveness",
      summary: input.repo.archived
        ? "Repository is archived and read-only."
        : input.repo.openIssues === 0
          ? "No open issues on the source repository."
          : `${input.repo.openIssues} open ${input.repo.openIssues === 1 ? "issue" : "issues"} on the source repository.`,
    });
  }

  // 4. Adoption (when installs or GitHub stars are available)
  const installs = input.installs ?? 0;
  const stars = input.repo?.stars;
  const adoptionParts: string[] = [];
  if (installs > 0) {
    adoptionParts.push(`${formatCompactCount(installs)} ${installs === 1 ? "installation" : "installations"}`);
  }
  if (stars !== undefined && stars > 0) {
    adoptionParts.push(`${formatCompactCount(stars)} ${stars === 1 ? "star" : "stars"}`);
  }
  if (adoptionParts.length > 0) {
    signals.push({
      id: "adoption",
      summary: `${adoptionParts.join(", ")}.`,
    });
  }

  // Overall grade
  let grade: PluginHealthGrade;
  let summary: string;

  if (input.repo?.archived) {
    grade = "low";
    summary = "Source repository is archived.";
  } else if (freshestAge !== undefined && freshestAge <= 30 && hygieneScore >= 3) {
    grade = "excellent";
    summary = "Actively maintained with complete listing metadata.";
  } else if (freshestAge !== undefined && freshestAge <= 90 && hygieneScore >= 2) {
    grade = "good";
    summary = "Maintained with recent activity.";
  } else if (freshestAge !== undefined && freshestAge <= 180) {
    grade = "fair";
    summary = "Updated within the last 6 months.";
  } else if (freshestAge !== undefined) {
    grade = "low";
    summary = "No recent updates in over 6 months.";
  } else {
    grade = hygieneScore >= 3 ? "good" : "fair";
    summary = "Published in the registry.";
  }

  return { grade, summary, signals };
}

import type { VersionDoc } from "./npm.ts";
import { parseHttpsUrl, type PluginFundingLink } from "./record.ts";

export type KnownFundingPlatform =
  | "github"
  | "kofi"
  | "buymeacoffee"
  | "opencollective"
  | "patreon"
  | "polar"
  | "liberapay"
  | "paypal";

export interface RawGitHubFundingLink {
  platform?: string | null;
  url?: string | null;
}

const PLATFORM_ALIASES: Record<string, KnownFundingPlatform> = {
  github: "github",
  githubsponsors: "github",
  gh: "github",
  ghsponsors: "github",
  kofi: "kofi",
  buymeacoffee: "buymeacoffee",
  bmc: "buymeacoffee",
  opencollective: "opencollective",
  oc: "opencollective",
  patreon: "patreon",
  polar: "polar",
  polarsh: "polar",
  liberapay: "liberapay",
  paypal: "paypal",
  paypalme: "paypal",
};

const GENERIC_PLATFORM_KEYS = new Set([
  "custom",
  "individual",
  "corporate",
  "organization",
  "other",
  "funding",
  "donate",
  "sponsor",
]);

const CASE_INSENSITIVE_PATH_HOSTS = new Set([
  "github.com",
  "ko-fi.com",
  "buymeacoffee.com",
  "buymeacoff.ee",
  "opencollective.com",
  "patreon.com",
  "polar.sh",
  "liberapay.com",
  "paypal.me",
  "paypal.com",
]);

function compactKey(value: string | undefined | null): string {
  return typeof value === "string" ? value.trim().toLowerCase().replace(/[^a-z0-9]/g, "") : "";
}

function normalizedHost(parsed: URL): string {
  return parsed.hostname.replace(/^www\./, "").toLowerCase();
}

export function inferFundingPlatformFromUrl(url: string): KnownFundingPlatform | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  const host = normalizedHost(parsed);
  const path = parsed.pathname.toLowerCase();

  if (host === "github.com") {
    const segments = path.split("/").filter(Boolean);
    if (segments[0] === "sponsors" && segments.length >= 2) return "github";
    return undefined;
  }
  if (host === "ko-fi.com") return "kofi";
  if (host === "buymeacoffee.com" || host === "buymeacoff.ee") return "buymeacoffee";
  if (host === "opencollective.com") return "opencollective";
  if (host === "patreon.com") return "patreon";
  if (host === "polar.sh") return "polar";
  if (host === "liberapay.com") return "liberapay";
  if (host === "paypal.me") return "paypal";
  if (
    host === "paypal.com" &&
    (path.startsWith("/paypalme/") || path.startsWith("/donate") || path.startsWith("/cgi-bin/webscr"))
  ) {
    return "paypal";
  }
  return undefined;
}

/**
 * Normalizes a funding platform string into a canonical identifier, falling back to URL inference
 * when the declared platform is omitted or generic (such as GitHub's "CUSTOM" or npm's "individual").
 */
export function normalizeFundingPlatform(
  rawPlatform: string | undefined | null,
  url?: string,
): string | undefined {
  const key = compactKey(rawPlatform);
  if (key && PLATFORM_ALIASES[key]) return PLATFORM_ALIASES[key];
  if (url) {
    const inferred = inferFundingPlatformFromUrl(url);
    if (inferred) return inferred;
  }
  if (!key || GENERIC_PLATFORM_KEYS.has(key)) return undefined;
  return rawPlatform!.trim().toLowerCase();
}

function rewriteGitHubSponsorUrl(url: string, rawPlatform: string | undefined | null): string {
  const key = compactKey(rawPlatform);
  if (key !== "github" && key !== "githubsponsors" && key !== "gh" && key !== "ghsponsors") {
    return url;
  }
  try {
    const parsed = new URL(url);
    if (normalizedHost(parsed) !== "github.com") return url;
    const segments = parsed.pathname.split("/").filter(Boolean);
    if (segments.length === 1) {
      return `https://github.com/sponsors/${segments[0]}`;
    }
    return url;
  } catch {
    return url;
  }
}

function canonicalFundingUrlKey(url: string): string {
  const parsed = new URL(url);
  const host = normalizedHost(parsed);
  const trimmedPath = parsed.pathname.replace(/\/+$/, "");
  const path = CASE_INSENSITIVE_PATH_HOSTS.has(host) ? trimmedPath.toLowerCase() : trimmedPath;
  return `${host}${path}${parsed.search}`;
}

/** Validates HTTPS URLs, normalizes platform IDs, and deduplicates by canonical URL in first-seen order. */
export function normalizeFundingLinks(
  entries: readonly { url?: unknown; platform?: string | null; label?: string | null }[],
): PluginFundingLink[] {
  const seen = new Set<string>();
  const result: PluginFundingLink[] = [];
  for (const entry of entries) {
    const safeUrl = parseHttpsUrl(entry.url);
    if (!safeUrl) continue;
    const rewrittenUrl = rewriteGitHubSponsorUrl(safeUrl, entry.platform);
    const dedupKey = canonicalFundingUrlKey(rewrittenUrl);
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    const platform = normalizeFundingPlatform(entry.platform, rewrittenUrl);
    const label =
      typeof entry.label === "string" && entry.label.trim() ? entry.label.trim() : undefined;
    result.push({
      url: rewrittenUrl,
      ...(platform ? { platform } : {}),
      ...(label ? { label } : {}),
    });
  }
  return result;
}

/** Parses npm/git package.json `funding` in string, object, or array form. */
export function parsePackageFunding(raw: VersionDoc["funding"]): PluginFundingLink[] | undefined {
  if (!raw) return undefined;
  const entries = Array.isArray(raw) ? raw : [raw];
  const normalized = normalizeFundingLinks(
    entries.map((entry) =>
      typeof entry === "string"
        ? { url: entry }
        : entry && typeof entry === "object"
          ? { url: entry.url, platform: entry.type }
          : {},
    ),
  );
  return normalized.length > 0 ? normalized : undefined;
}

/** Extracts `funding` from a raw `package.json` text, ignoring absent or invalid JSON. */
export function parsePackageJsonFunding(text: string | null | undefined): PluginFundingLink[] | undefined {
  if (!text) return undefined;
  try {
    const parsed = JSON.parse(text) as { funding?: VersionDoc["funding"] };
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
    return parsePackageFunding(parsed.funding);
  } catch {
    return undefined;
  }
}

/** Parses GitHub GraphQL `repository.fundingLinks` entries. */
export function parseGitHubFundingLinks(
  raw: readonly RawGitHubFundingLink[] | null | undefined,
): PluginFundingLink[] | undefined {
  if (!raw || raw.length === 0) return undefined;
  const normalized = normalizeFundingLinks(
    raw.map((entry) => ({ url: entry.url, platform: entry.platform })),
  );
  return normalized.length > 0 ? normalized : undefined;
}

export interface FundingWaterfallInput {
  listing?: readonly PluginFundingLink[];
  manifest?: readonly PluginFundingLink[];
  package?: readonly PluginFundingLink[];
  github?: readonly PluginFundingLink[];
}

/**
 * Resolves funding links using one deterministic precedence waterfall:
 * 1. Registry record override (`listing.funding`) — explicit `[]` opts out of all lower layers.
 * 2. Plugin manifest (`paseo-plugin.json` `funding`) — explicit `[]` opts out of `package.json` and GitHub.
 * 3. `package.json` `funding` (both npm and git plugins) — falls through when absent or empty.
 * 4. GitHub repository `fundingLinks` (`.github/FUNDING.yml` at repo or `<owner>/.github` level).
 *
 * Owner-level GitHub Sponsors (`hasSponsorsListing`) is intentionally excluded so plugins never
 * gain Sponsor buttons unless the author explicitly opted in via one of the four sources above.
 */
export function resolveFundingWaterfall(
  input: FundingWaterfallInput,
): PluginFundingLink[] | undefined {
  if (input.listing !== undefined) {
    const normalized = normalizeFundingLinks(input.listing);
    return normalized.length > 0 ? normalized : undefined;
  }
  if (input.manifest !== undefined) {
    const normalized = normalizeFundingLinks(input.manifest);
    return normalized.length > 0 ? normalized : undefined;
  }
  if (input.package && input.package.length > 0) {
    const normalized = normalizeFundingLinks(input.package);
    if (normalized.length > 0) return normalized;
  }
  if (input.github && input.github.length > 0) {
    const normalized = normalizeFundingLinks(input.github);
    if (normalized.length > 0) return normalized;
  }
  return undefined;
}

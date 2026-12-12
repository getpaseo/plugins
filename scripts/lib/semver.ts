const NUMERIC_PART = /^(?:0|[1-9]\d*)$/;
const WILDCARD_PART = /^[xX*]$/;
const PRERELEASE_IDENT = /^(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)$/;
const BUILD_IDENT = /^[0-9A-Za-z-]+$/;

function isPartialVersion(raw: string): boolean {
  const version = raw.startsWith("v") ? raw.slice(1) : raw;
  if (!version) return false;

  const plusIndex = version.indexOf("+");
  const build = plusIndex === -1 ? undefined : version.slice(plusIndex + 1);
  if (build !== undefined) {
    if (!build || !build.split(".").every((part) => BUILD_IDENT.test(part))) return false;
  }

  const withoutBuild = plusIndex === -1 ? version : version.slice(0, plusIndex);
  const dashIndex = withoutBuild.indexOf("-");
  const prerelease = dashIndex === -1 ? undefined : withoutBuild.slice(dashIndex + 1);
  if (prerelease !== undefined) {
    if (!prerelease || !prerelease.split(".").every((part) => PRERELEASE_IDENT.test(part))) return false;
  }

  const core = dashIndex === -1 ? withoutBuild : withoutBuild.slice(0, dashIndex);
  const parts = core.split(".");
  if (parts.length < 1 || parts.length > 3) return false;

  let sawWildcard = false;
  for (const part of parts) {
    if (WILDCARD_PART.test(part)) {
      sawWildcard = true;
    } else if (NUMERIC_PART.test(part)) {
      if (sawWildcard) return false;
    } else {
      return false;
    }
  }

  if ((prerelease !== undefined || build !== undefined) && (sawWildcard || parts.length < 3)) {
    return false;
  }
  return true;
}

function isComparator(token: string): boolean {
  const match = /^(<=|>=|<|>|=|\^|~)?(.+)$/.exec(token);
  if (!match) return false;
  return isPartialVersion(match[2]);
}

/** Validate npm semver range syntax (e.g. ">=0.8.0", "^1.0.0 || >=2.0.0-beta.1", "*"). */
export function isValidSemverRange(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  const sets = trimmed.split("||");
  for (const rawSet of sets) {
    const set = rawSet.trim();
    if (!set) return false;
    const hyphen = /^(.+?)\s+-\s+(.+)$/.exec(set);
    if (hyphen) {
      if (!isPartialVersion(hyphen[1].trim()) || !isPartialVersion(hyphen[2].trim())) return false;
      continue;
    }
    const normalized = set.replace(/(<=|>=|<|>|=|\^|~)\s+/g, "$1");
    if (!normalized.split(/\s+/).every(isComparator)) return false;
  }
  return true;
}

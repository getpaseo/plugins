const NUMERIC_PART = /^(?:0|[1-9]\d*)$/;
const WILDCARD_PART = /^[xX*]$/;
const PRERELEASE_IDENT = /^(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)$/;
const BUILD_IDENT = /^[0-9A-Za-z-]+$/;

export interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

/** Parse an exact SemVer 2.0.0 version (without leading `v`), or return null. */
export function parseSemver(raw: string): ParsedSemver | null {
  const plusIndex = raw.indexOf("+");
  const build = plusIndex === -1 ? undefined : raw.slice(plusIndex + 1);
  if (build !== undefined && (!build || !build.split(".").every((part) => BUILD_IDENT.test(part)))) {
    return null;
  }

  const withoutBuild = plusIndex === -1 ? raw : raw.slice(0, plusIndex);
  const dashIndex = withoutBuild.indexOf("-");
  const prereleaseRaw = dashIndex === -1 ? undefined : withoutBuild.slice(dashIndex + 1);
  let prerelease: string[] = [];
  if (prereleaseRaw !== undefined) {
    if (!prereleaseRaw) return null;
    prerelease = prereleaseRaw.split(".");
    if (!prerelease.every((part) => PRERELEASE_IDENT.test(part))) return null;
  }

  const core = dashIndex === -1 ? withoutBuild : withoutBuild.slice(0, dashIndex);
  const parts = core.split(".");
  if (parts.length !== 3 || !parts.every((part) => NUMERIC_PART.test(part))) return null;

  return {
    major: Number(parts[0]),
    minor: Number(parts[1]),
    patch: Number(parts[2]),
    prerelease,
  };
}

/** Compare two exact SemVer 2.0.0 versions (-1, 0, 1), or null if either is non-semver. */
export function compareSemver(a: string, b: string): number | null {
  const parsedA = parseSemver(a);
  const parsedB = parseSemver(b);
  if (!parsedA || !parsedB) return null;

  for (const [left, right] of [
    [parsedA.major, parsedB.major],
    [parsedA.minor, parsedB.minor],
    [parsedA.patch, parsedB.patch],
  ] as const) {
    if (left !== right) return left < right ? -1 : 1;
  }

  const preA = parsedA.prerelease;
  const preB = parsedB.prerelease;
  if (preA.length === 0 && preB.length === 0) return 0;
  if (preA.length === 0) return 1;
  if (preB.length === 0) return -1;

  const limit = Math.min(preA.length, preB.length);
  for (let i = 0; i < limit; i += 1) {
    const idA = preA[i];
    const idB = preB[i];
    if (idA === idB) continue;
    const numA = NUMERIC_PART.test(idA);
    const numB = NUMERIC_PART.test(idB);
    if (numA && numB) return Number(idA) < Number(idB) ? -1 : 1;
    if (numA !== numB) return numA ? -1 : 1;
    return idA < idB ? -1 : 1;
  }

  if (preA.length === preB.length) return 0;
  return preA.length < preB.length ? -1 : 1;
}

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

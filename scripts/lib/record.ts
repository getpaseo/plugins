import { parseTranslations, type ListingTranslations } from "./translations.ts";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { githubOwner } from "./repository.ts";
import { parseMedia } from "./media.ts";
import { isRecordDate, isRecordTimestamp, RECORD_DATE_FORMAT, recordTime } from "./dates.ts";
import { isValidSemverRange } from "./semver.ts";

export interface PluginActionLink {
  label: string;
  url: string;
  icon?: string;
}

export interface PluginFundingLink {
  url: string;
  platform?: string;
  label?: string;
}

export interface PluginRequirementsSummary {
  paseo?: string;
  app?: string;
}

export type UnknownFieldHandler = (fieldPath: string) => void;

const ACTION_LINK_KEYS = new Set(["label", "url", "icon"]);
const FUNDING_LINK_KEYS = new Set(["url", "platform", "label"]);
const REQUIREMENT_KEYS = new Set(["paseo", "app"]);

function checkAllowedKeys(
  obj: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  prefix: string,
  onUnknownField?: UnknownFieldHandler,
): void {
  for (const key of Object.keys(obj)) {
    if (allowed.has(key)) continue;
    const fieldPath = `${prefix}.${key}`;
    if (onUnknownField) onUnknownField(fieldPath);
    else throw new Error(`unknown field "${fieldPath}"`);
  }
}

export type PluginReviewStatus = "passed" | "passed_with_notes" | "unreviewed";

export interface PluginReviewItem {
  id: string;
  label?: string;
  summary: string;
  details?: string;
}

export interface PluginReviewRecord {
  status: PluginReviewStatus;
  score: number;
  reviewedAt?: string;
  reviewUrl?: string;
  policyUrl?: string;
  platforms?: string[];
  notes: PluginReviewItem[];
  passed: PluginReviewItem[];
  capabilities: PluginReviewItem[];
}

/** One file in plugins/. Humans edit categories and listing; the bot writes the rest. */
export interface PluginRecord {
  id: string;
  artifact: PluginArtifact;
  repository: {
    url: string;
    /** Present only when npm provenance proves which commit built the tarball. */
    commit?: string;
  };
  categories: string[];
  submittedAt: string;
  /** GitHub login of whoever opened the submission issue. */
  submittedBy?: string;
  /** When the first reviewed version was approved and listed. Updates keep it. */
  publishedAt: string;
  /** When the pinned version was approved. Updates move it. */
  reviewedAt: string;
  /** Structured findings and neutral capability disclosures from the latest artifact review. */
  review?: PluginReviewRecord;
  /** Per-field overrides for metadata from the pinned paseo-plugin.json. */
  listing?: PluginListingOverrides;
}

export interface PluginListingOverrides {
  translations?: ListingTranslations;
  name?: string;
  description?: string;
  icon?: string;
  media?: string[];
  links?: PluginActionLink[];
  funding?: PluginFundingLink[];
  requirements?: PluginRequirementsSummary;
}

export const RECORDS_DIR = fileURLToPath(new URL("../../plugins", import.meta.url));

const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PACKAGE_PATTERN = /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/;
const INTEGRITY_PATTERN = /^sha512-[A-Za-z0-9+/]+=*$/;
const COMMIT_PATTERN = /^[0-9a-f]{40}$/;
const REVIEW_STATUSES = new Set<string>(["passed", "passed_with_notes", "unreviewed"]);
const RECORD_KEYS = [
  "id",
  "artifact",
  "repository",
  "categories",
  "submittedAt",
  "submittedBy",
  "publishedAt",
  "reviewedAt",
  "review",
  "listing",
] as const;

export function parseHttpsUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

export function parseActionLinks(
  raw: unknown,
  prefix: string,
  onUnknownField?: UnknownFieldHandler,
): PluginActionLink[] {
  if (!Array.isArray(raw)) throw new Error(`${prefix} must be an array`);
  return raw.map((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`${prefix}[${index}] must be an object`);
    }
    const obj = entry as Record<string, unknown>;
    checkAllowedKeys(obj, ACTION_LINK_KEYS, `${prefix}[${index}]`, onUnknownField);
    if (typeof obj.label !== "string" || !obj.label.trim()) {
      throw new Error(`${prefix}[${index}].label must be a non-empty string`);
    }
    const url = parseHttpsUrl(obj.url);
    if (!url) throw new Error(`${prefix}[${index}].url must be an https URL`);
    if (obj.icon !== undefined && (typeof obj.icon !== "string" || !obj.icon.trim())) {
      throw new Error(`${prefix}[${index}].icon must be a non-empty string`);
    }
    return {
      label: obj.label.trim(),
      url,
      ...(typeof obj.icon === "string" ? { icon: obj.icon.trim() } : {}),
    };
  });
}

export function parseFundingLinks(
  raw: unknown,
  prefix: string,
  onUnknownField?: UnknownFieldHandler,
): PluginFundingLink[] {
  if (!Array.isArray(raw)) throw new Error(`${prefix} must be an array`);
  return raw.map((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`${prefix}[${index}] must be an object`);
    }
    const obj = entry as Record<string, unknown>;
    checkAllowedKeys(obj, FUNDING_LINK_KEYS, `${prefix}[${index}]`, onUnknownField);
    const url = parseHttpsUrl(obj.url);
    if (!url) throw new Error(`${prefix}[${index}].url must be an https URL`);
    if (obj.platform !== undefined && (typeof obj.platform !== "string" || !obj.platform.trim())) {
      throw new Error(`${prefix}[${index}].platform must be a non-empty string`);
    }
    if (obj.label !== undefined && (typeof obj.label !== "string" || !obj.label.trim())) {
      throw new Error(`${prefix}[${index}].label must be a non-empty string`);
    }
    return {
      url,
      ...(typeof obj.platform === "string" ? { platform: obj.platform.trim() } : {}),
      ...(typeof obj.label === "string" ? { label: obj.label.trim() } : {}),
    };
  });
}

export function parseRequirements(
  raw: unknown,
  prefix: string,
  onUnknownField?: UnknownFieldHandler,
): PluginRequirementsSummary {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`${prefix} must be an object`);
  }
  const obj = raw as Record<string, unknown>;
  checkAllowedKeys(obj, REQUIREMENT_KEYS, prefix, onUnknownField);
  const summary: PluginRequirementsSummary = {};
  for (const key of ["paseo", "app"] as const) {
    if (obj[key] === undefined) continue;
    if (typeof obj[key] !== "string" || !obj[key].trim()) {
      throw new Error(`${prefix}.${key} must be a non-empty string`);
    }
    const range = obj[key].trim();
    if (!isValidSemverRange(range)) {
      throw new Error(`${prefix}.${key} must be a valid npm semver range (such as ">=0.8.0")`);
    }
    summary[key] = range;
  }
  return summary;
}

function parseReviewItems(raw: unknown, field: string): PluginReviewItem[] {
  if (!Array.isArray(raw)) throw new Error(`review.${field} must be an array`);
  return raw.map((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`review.${field}[${index}] must be an object`);
    }
    const obj = entry as Record<string, unknown>;
    for (const key of Object.keys(obj)) {
      if (key !== "id" && key !== "label" && key !== "summary" && key !== "details") {
        throw new Error(`unknown field "review.${field}[${index}].${key}"`);
      }
    }
    if (typeof obj.id !== "string" || !obj.id.trim()) {
      throw new Error(`review.${field}[${index}].id must be a non-empty string`);
    }
    if (typeof obj.summary !== "string" || !obj.summary.trim()) {
      throw new Error(`review.${field}[${index}].summary must be a non-empty string`);
    }
    if (obj.label !== undefined && (typeof obj.label !== "string" || !obj.label.trim())) {
      throw new Error(`review.${field}[${index}].label must be a non-empty string`);
    }
    if (obj.details !== undefined && (typeof obj.details !== "string" || !obj.details.trim())) {
      throw new Error(`review.${field}[${index}].details must be a non-empty string`);
    }
    return {
      id: obj.id.trim(),
      ...(typeof obj.label === "string" ? { label: obj.label.trim() } : {}),
      summary: obj.summary.trim(),
      ...(typeof obj.details === "string" ? { details: obj.details.trim() } : {}),
    };
  });
}

function parseReviewRecord(raw: unknown): PluginReviewRecord {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("review must be an object");
  }
  const obj = raw as Record<string, unknown>;
  const allowed = new Set([
    "status",
    "score",
    "reviewedAt",
    "reviewUrl",
    "policyUrl",
    "platforms",
    "notes",
    "passed",
    "capabilities",
  ]);
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) throw new Error(`unknown field "review.${key}"`);
  }
  if (typeof obj.status !== "string" || !REVIEW_STATUSES.has(obj.status)) {
    throw new Error('review.status must be "passed", "passed_with_notes", or "unreviewed"');
  }
  if (
    typeof obj.score !== "number" ||
    !Number.isInteger(obj.score) ||
    obj.score < 1 ||
    obj.score > 4
  ) {
    throw new Error("review.score must be an integer from 1 to 4");
  }
  if (obj.reviewedAt !== undefined && !isRecordDate(obj.reviewedAt)) {
    throw new Error(`review.reviewedAt must be ${RECORD_DATE_FORMAT}`);
  }
  let reviewUrl: string | undefined;
  if (obj.reviewUrl !== undefined) {
    reviewUrl = parseHttpsUrl(obj.reviewUrl);
    if (!reviewUrl) throw new Error("review.reviewUrl must be an https URL");
  }
  let policyUrl: string | undefined;
  if (obj.policyUrl !== undefined) {
    policyUrl = parseHttpsUrl(obj.policyUrl);
    if (!policyUrl) throw new Error("review.policyUrl must be an https URL");
  }
  let platforms: string[] | undefined;
  if (obj.platforms !== undefined) {
    if (!Array.isArray(obj.platforms)) throw new Error("review.platforms must be an array");
    platforms = obj.platforms.map((entry, index) => {
      if (typeof entry !== "string" || !entry.trim()) {
        throw new Error(`review.platforms[${index}] must be a non-empty string`);
      }
      return entry.trim();
    });
  }
  return {
    status: obj.status as PluginReviewStatus,
    score: obj.score,
    ...(typeof obj.reviewedAt === "string" ? { reviewedAt: obj.reviewedAt } : {}),
    ...(reviewUrl ? { reviewUrl } : {}),
    ...(policyUrl ? { policyUrl } : {}),
    ...(platforms ? { platforms } : {}),
    notes: parseReviewItems(obj.notes ?? [], "notes"),
    passed: parseReviewItems(obj.passed ?? [], "passed"),
    capabilities: parseReviewItems(obj.capabilities ?? [], "capabilities"),
  };
}

export function parseRecord(raw: unknown, knownCategories: Set<string>): PluginRecord {
  const problems: string[] = [];
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error("record must be a JSON object");
  }
  const value = raw as Record<string, unknown>;
  for (const key of Object.keys(value)) {
    if (!(RECORD_KEYS as readonly string[]).includes(key)) problems.push(`unknown field "${key}"`);
  }
  const str = (key: string, pattern?: RegExp): string | undefined => {
    const field = value[key];
    if (field === undefined) return undefined;
    if (typeof field !== "string" || field.length === 0) {
      problems.push(`${key} must be a non-empty string`);
      return undefined;
    }
    if (pattern && !pattern.test(field)) problems.push(`${key} "${field}" is malformed`);
    return field;
  };
  const required = (key: string, pattern?: RegExp): string => {
    const field = str(key, pattern);
    if (field === undefined && value[key] === undefined) problems.push(`${key} is required`);
    return field ?? "";
  };

  const id = required("id", ID_PATTERN);
  let artifact: PluginArtifact;
  try {
    artifact = parseArtifact(value.artifact);
  } catch (error) {
    problems.push(String(error));
  }
  const submittedAt = required("submittedAt");
  const publishedAt = required("publishedAt");
  const reviewedAt = required("reviewedAt");
  const submittedBy = str("submittedBy");
  for (const key of ["submittedAt", "publishedAt", "reviewedAt"]) {
    if (value[key] !== undefined && !isRecordDate(value[key]))
      problems.push(`${key} must be ${RECORD_DATE_FORMAT}`);
  }

  let repository: PluginRecord["repository"] | undefined;
  if (value.repository === undefined) problems.push("repository is required");
  if (value.repository !== undefined) {
    const repo = value.repository as Record<string, unknown>;
    if (typeof repo !== "object" || repo === null || typeof repo.url !== "string") {
      problems.push("repository must be an object with a url");
    } else {
      if (!/^https:\/\/\S+$/.test(repo.url)) problems.push("repository.url must be an https URL");
      if (
        repo.commit !== undefined &&
        (typeof repo.commit !== "string" || !COMMIT_PATTERN.test(repo.commit))
      ) {
        problems.push("repository.commit must be a 40-character SHA");
      }
      for (const key of Object.keys(repo)) {
        if (key !== "url" && key !== "commit") problems.push(`unknown field "repository.${key}"`);
      }
      repository = {
        url: repo.url,
        ...(typeof repo.commit === "string" ? { commit: repo.commit } : {}),
      };
    }
  }

  if (repository && githubOwner(repository.url)?.toLowerCase() !== id.split("/")[0])
    problems.push("id owner must match repository owner");

  const categories = Array.isArray(value.categories) ? (value.categories as unknown[]) : [];
  if (!Array.isArray(value.categories) || categories.length === 0)
    problems.push("categories must list at least one category");
  for (const category of categories) {
    if (typeof category !== "string" || !knownCategories.has(category))
      problems.push(`unknown category "${String(category)}"`);
  }
  if (new Set(categories).size !== categories.length) problems.push("categories must not repeat");

  let review: PluginReviewRecord | undefined;
  if (value.review !== undefined) {
    try { review = parseReviewRecord(value.review); }
    catch (error) { problems.push((error as Error).message); }
  }

  let listing: PluginListingOverrides | undefined;
  if (value.listing !== undefined) {
    const raw = value.listing as Record<string, unknown>;
    if (typeof raw !== "object" || raw === null) {
      problems.push("listing must be an object");
    } else {
      listing = {};
      if (raw.translations !== undefined) {
        try { listing.translations = parseTranslations(raw.translations); }
        catch (error) { problems.push(`listing.${(error as Error).message}`); }
      }
      if (raw.name !== undefined) {
        if (typeof raw.name !== "string" || !raw.name.trim())
          problems.push("listing.name must be a non-empty string");
        else listing.name = raw.name;
      }
      if (raw.description !== undefined) {
        if (typeof raw.description !== "string" || !raw.description.trim())
          problems.push("listing.description must be a non-empty string");
        else listing.description = raw.description;
      }
      if (raw.icon !== undefined) {
        if (typeof raw.icon !== "string" || !/^https:\/\/\S+\.png$/i.test(raw.icon))
          problems.push("listing.icon must be an https PNG URL");
        else listing.icon = raw.icon;
      }
      if (raw.media !== undefined) {
        try { listing.media = parseMedia(raw.media); }
        catch (error) { problems.push(`listing.${(error as Error).message}`); }
      }
      if (listing.media?.length === 0 && listing.translations) {
        for (const [locale, entry] of Object.entries(listing.translations)) {
          if (entry.media && entry.media.length > 0) {
            problems.push(`listing.translations.${locale}.media requires non-empty default listing.media`);
          }
        }
      }
      if (raw.links !== undefined) {
        try { listing.links = parseActionLinks(raw.links, "listing.links"); }
        catch (error) { problems.push((error as Error).message); }
      }
      if (raw.funding !== undefined) {
        try { listing.funding = parseFundingLinks(raw.funding, "listing.funding"); }
        catch (error) { problems.push((error as Error).message); }
      }
      if (raw.requirements !== undefined) {
        try { listing.requirements = parseRequirements(raw.requirements, "listing.requirements"); }
        catch (error) { problems.push((error as Error).message); }
      }
      for (const key of Object.keys(raw)) {
        if (!["name", "description", "icon", "media", "translations", "links", "funding", "requirements"].includes(key))
          problems.push(`unknown field "listing.${key}"`);
      }
    }
  }

  if (problems.length > 0) throw new Error(problems.join("; "));
  return {
    id,
    artifact: artifact!,
    repository: repository!,
    categories: categories as string[],
    submittedAt,
    ...(submittedBy ? { submittedBy } : {}),
    publishedAt,
    reviewedAt,
    ...(review ? { review } : {}),
    ...(listing ? { listing } : {}),
  };
}

const RECORD_DATES = ["submittedAt", "publishedAt", "reviewedAt"] as const;

/**
 * Date rules across a change, against the record as listed on main (absent for a new record):
 * submission and first listing times never change, and every date the change writes carries the time.
 */
export function recordDateProblems(record: PluginRecord, listed: Record<string, unknown> | undefined): string[] {
  const problems: string[] = [];
  for (const key of ["submittedAt", "publishedAt"] as const) {
    if (listed && listed[key] !== record[key])
      problems.push(`${key} must stay ${JSON.stringify(listed[key])}; an update moves reviewedAt only`);
  }
  for (const key of RECORD_DATES) {
    if (record[key] !== listed?.[key] && !isRecordTimestamp(record[key]))
      problems.push(`${key} must be a UTC timestamp, such as ${recordTime()}`);
  }
  return problems;
}

/**
 * The thing a record lists, so one package or one plugin directory of one repository
 * is listed once: `package "@omercnet/paseo-dracula"` or
 * `repository "https://github.com/linhmh8/agent-lobby"` (with `/path` for a subdirectory).
 */
export function artifactKey(
  artifact: { kind: "npm"; package: string } | { kind: "git"; remote: string; pluginPath?: string },
): string {
  if (artifact.kind === "npm") return `package "${artifact.package}"`;
  const remote = artifact.remote.toLowerCase().replace(/\.git$/, "");
  return `repository "${artifact.pluginPath ? `${remote}/${artifact.pluginPath}` : remote}"`;
}

export function recordPath(id: string, dir = RECORDS_DIR): string {
  return join(dir, `${id}.json`);
}

export function readRecords(
  knownCategories: Set<string>, dir = RECORDS_DIR,
  onProblem?: (id: string, error: Error) => void,
): PluginRecord[] {
  const files = readdirSync(dir, { recursive: true })
    .map(String)
    .filter((name) => name.endsWith(".json"))
    .sort();
  const records: PluginRecord[] = [];
  const problems: string[] = [];
  for (const file of files) {
    try {
      const record = parseRecord(
        JSON.parse(readFileSync(join(dir, file), "utf8")),
        knownCategories,
      );
      if (`${record.id}.json` !== file)
        throw new Error(`file name must match id "${record.id}"`);
      records.push(record);
    } catch (error) {
      if (onProblem) onProblem(file.slice(0, -5), error as Error);
      else problems.push(`${file}: ${(error as Error).message}`);
    }
  }
  const ids = new Map<string, number>();
  const artifacts = new Map<string, number>();
  for (const record of records) {
    ids.set(record.id, (ids.get(record.id) ?? 0) + 1);
    const key = artifactKey(record.artifact);
    artifacts.set(key, (artifacts.get(key) ?? 0) + 1);
  }
  for (const [id, count] of ids)
    if (count > 1) problems.push(`id "${id}" is listed ${count} times`);
  for (const [key, count] of artifacts)
    if (count > 1) problems.push(`${key} is listed ${count} times`);
  if (!onProblem && problems.length > 0) throw new Error(problems.join("\n"));
  if (!onProblem) return records;
  return records.filter((record) => {
    const key = artifactKey(record.artifact);
    if (ids.get(record.id)! > 1 || artifacts.get(key)! > 1) {
      onProblem(record.id, new Error(`${key} is listed ${artifacts.get(key)} times`));
      return false;
    }
    return true;
  });
}

export function serializeRecord(record: PluginRecord): string {
  const ordered: Record<string, unknown> = {};
  for (const key of RECORD_KEYS) if (record[key] !== undefined) ordered[key] = record[key];
  return `${JSON.stringify(ordered, null, 2)}\n`;
}

export function writeRecord(record: PluginRecord, dir = RECORDS_DIR): string {
  const path = recordPath(record.id, dir);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, serializeRecord(record));
  return path;
}

export type PluginArtifact =
  | { kind: "npm"; package: string; version: string; resolved: string; integrity: string }
  | { kind: "git"; remote: string; commit: string; tag?: string; pluginPath?: string };

export function parseArtifact(raw: unknown): PluginArtifact {
  if (!raw || typeof raw !== "object") throw new Error("artifact is required");
  const artifact = raw as Record<string, unknown>;
  if (artifact.kind === "npm") {
    if (typeof artifact.package !== "string" || !PACKAGE_PATTERN.test(artifact.package))
      throw new Error("artifact.package is malformed");
    if (
      typeof artifact.version !== "string" ||
      !/^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/.test(artifact.version)
    )
      throw new Error("artifact.version must be exact");
    if (typeof artifact.integrity !== "string" || !INTEGRITY_PATTERN.test(artifact.integrity))
      throw new Error(`integrity "${artifact.integrity}" is malformed`);
    if (typeof artifact.resolved !== "string" || !/^https:\/\/\S+$/.test(artifact.resolved))
      throw new Error("artifact.resolved must be an https URL");
    return {
      kind: "npm",
      package: artifact.package,
      version: artifact.version,
      resolved: artifact.resolved,
      integrity: artifact.integrity,
    };
  }
  if (artifact.kind === "git") {
    if (
      typeof artifact.remote !== "string" ||
      !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+(?:\.git)?$/.test(artifact.remote)
    )
      throw new Error("artifact.remote must be a GitHub repository URL");
    if (typeof artifact.commit !== "string" || !COMMIT_PATTERN.test(artifact.commit))
      throw new Error("artifact.commit must be a full SHA");
    if (artifact.tag !== undefined &&
      (typeof artifact.tag !== "string" || !artifact.tag || artifact.tag.startsWith("-")))
      throw new Error("artifact.tag must be a non-empty tag");
    if (
      artifact.pluginPath !== undefined &&
      (typeof artifact.pluginPath !== "string" ||
        artifact.pluginPath.split(/[\\/]/).some((p) => !p || p === ".." || p === "."))
    )
      throw new Error("artifact.pluginPath must be a relative directory");
    return {
      kind: "git",
      remote: artifact.remote,
      commit: artifact.commit,
      ...(typeof artifact.tag === "string" ? { tag: artifact.tag } : {}),
      ...(typeof artifact.pluginPath === "string" ? { pluginPath: artifact.pluginPath } : {}),
    };
  }
  throw new Error("unsupported artifact kind");
}

import { parseTranslations, mergeTranslations, type ListingTranslations } from "./translations.ts";
import type { ArtifactFiles } from "./artifact-files.ts";
import { mediaKind } from "./media.ts";
import type { VersionDoc } from "./npm.ts";
import { AuthorError } from "./problems.ts";
import {
  parseActionLinks,
  parseFundingLinks,
  parseHttpsUrl,
  parseRequirements,
  type PluginActionLink,
  type PluginFundingLink,
  type PluginRecord,
  type PluginRequirementsSummary,
} from "./record.ts";

export interface PluginMetadata {
  name: string;
  translations?: ListingTranslations;
  description: string;
  icon?: string;
  media: string[];
  links?: PluginActionLink[];
  funding?: PluginFundingLink[];
  requirements?: PluginRequirementsSummary;
}

/** Read metadata at the artifact pin and apply the registry's per-field overrides.
 * npm listings describe themselves with the package description instead of the manifest's.
 * Categories do not determine a plugin's type or its content requirements.
 */
export function resolveMetadata(
  files: ArtifactFiles,
  record: PluginRecord,
  packageDoc?: Pick<VersionDoc, "description" | "homepage" | "funding" | "engines"> | string,
): PluginMetadata {
  const artifact = record.artifact;
  const base = artifact.kind === "git"
    ? `${artifact.remote.replace(/\.git$/, "")}/raw/${artifact.commit}/${artifact.pluginPath ? `${encodePath(artifact.pluginPath)}/` : ""}`
    : `https://cdn.jsdelivr.net/npm/${artifact.package}@${artifact.version}/`;
  const doc = typeof packageDoc === "string" ? { description: packageDoc } : packageDoc;
  return readMetadata(files.manifest, record, base, doc);
}

function readMetadata(
  text: string | null,
  record: PluginRecord,
  base: string,
  doc?: Pick<VersionDoc, "description" | "homepage" | "funding" | "engines">,
): PluginMetadata {
  if (text === null) throw new AuthorError("The package does not contain paseo-plugin.json. Include the manifest and publish a new release.");
  let manifest: Record<string, unknown>;
  try {
    const raw: unknown = JSON.parse(text);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error();
    manifest = raw as Record<string, unknown>;
  } catch {
    throw new AuthorError("paseo-plugin.json must be a JSON object. Fix the manifest and publish a new release.");
  }
  const translations = mergeTranslations(manifest.translations === undefined ? {} : parseTranslations(manifest.translations), record.listing?.translations);
  const name = manifest.name;
  if (name !== undefined && (typeof name !== "string" || !name.trim())) invalid("name", "a non-empty string");
  const icon = manifest.icon;
  if (icon !== undefined && (typeof icon !== "string" || !isRelativePath(icon) || !/\.png$/i.test(icon))) {
    invalid("icon", "a relative PNG path inside the package, such as assets/icon.png");
  }
  const media = manifest.media;
  if (media !== undefined) {
    if (!Array.isArray(media)) invalid("media", "an array of image or video paths or HTTPS URLs");
    for (const [index, value] of (media as unknown[]).entries()) {
      if (typeof value !== "string" || !(value.startsWith("https://") ? mediaKind(value) : isRelativePath(value) && mediaKind(`${base}${encodePath(value)}`))) {
        invalid(`media[${index}]`, "an HTTPS image/video URL or a relative path inside the package (png, jpg, jpeg, webp, gif, mp4, webm)");
      }
    }
  }

  let manifestLinks: PluginActionLink[] | undefined;
  if (manifest.links !== undefined) {
    try { manifestLinks = parseActionLinks(manifest.links, "links"); }
    catch (error) { throw new AuthorError(`paseo-plugin.json: ${(error as Error).message}`); }
  }
  let manifestFunding: PluginFundingLink[] | undefined;
  if (manifest.funding !== undefined) {
    try { manifestFunding = parseFundingLinks(manifest.funding, "funding"); }
    catch (error) { throw new AuthorError(`paseo-plugin.json: ${(error as Error).message}`); }
  }
  let manifestRequirements: PluginRequirementsSummary | undefined;
  if (manifest.requirements !== undefined) {
    try { manifestRequirements = parseRequirements(manifest.requirements, "requirements"); }
    catch (error) { throw new AuthorError(`paseo-plugin.json: ${(error as Error).message}`); }
  }

  const assetUrl = (value: string): string => {
    if (value.startsWith("https://")) return value;
    return `${base}${encodePath(value)}`;
  };
  const selectedIcon = record.listing?.icon ?? (icon as string | undefined);
  const selectedMedia = record.listing?.media ?? (media as string[] | undefined) ?? [];

  const packageFunding = parsePackageFunding(doc?.funding);
  const selectedFunding = record.listing?.funding ?? manifestFunding ?? packageFunding;

  const selectedLinks = mergeHomepageLink(
    record.listing?.links ?? manifestLinks ?? [],
    doc?.homepage,
    record.repository.url,
  );

  const paseoRange =
    record.listing?.requirements?.paseo ??
    manifestRequirements?.paseo ??
    readEnginePaseo(manifest.engines) ??
    readEnginePaseo(doc?.engines);
  const requirements = paseoRange ? { paseo: paseoRange } : undefined;

  return {
    ...(Object.keys(translations).length ? { translations } : {}),
    name: record.listing?.name ?? (name as string | undefined) ?? humanizeId(record.id),
    description: record.listing?.description
      ?? (doc?.description !== undefined ? doc.description.trim() : undefined)
      ?? (typeof manifest.description === "string" ? manifest.description : ""),
    ...(selectedIcon !== undefined ? { icon: assetUrl(selectedIcon) } : {}),
    media: selectedMedia.map(assetUrl),
    ...(selectedLinks.length > 0 ? { links: selectedLinks } : {}),
    ...(selectedFunding && selectedFunding.length > 0 ? { funding: selectedFunding } : {}),
    ...(requirements ? { requirements } : {}),
  };
}

function readEnginePaseo(engines: unknown): string | undefined {
  if (!engines || typeof engines !== "object" || Array.isArray(engines)) return undefined;
  const paseo = (engines as Record<string, unknown>).paseo;
  return typeof paseo === "string" && paseo.trim() ? paseo.trim() : undefined;
}

function parsePackageFunding(raw: VersionDoc["funding"]): PluginFundingLink[] | undefined {
  if (!raw) return undefined;
  const entries = Array.isArray(raw) ? raw : [raw];
  const links: PluginFundingLink[] = [];
  for (const entry of entries) {
    const url = parseHttpsUrl(typeof entry === "string" ? entry : entry?.url);
    if (!url) continue;
    const platform =
      typeof entry === "object" && entry && typeof entry.type === "string" && entry.type.trim()
        ? entry.type.trim().toLowerCase()
        : inferFundingPlatform(url);
    links.push({ url, ...(platform ? { platform } : {}) });
  }
  return links.length > 0 ? links : undefined;
}

function inferFundingPlatform(url: string): string | undefined {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
    if (host === "github.com" && url.includes("/sponsors/")) return "github";
    if (host === "opencollective.com") return "opencollective";
    if (host === "ko-fi.com") return "kofi";
    if (host === "buymeacoffee.com") return "buymeacoffee";
    return undefined;
  } catch {
    return undefined;
  }
}

function mergeHomepageLink(
  links: PluginActionLink[],
  homepage: string | undefined,
  repositoryUrl: string,
): PluginActionLink[] {
  const safeHomepage = parseHttpsUrl(homepage);
  if (!safeHomepage) return links;
  const normalize = (url: string) => url.replace(/\/+$/, "").toLowerCase();
  const normalizedHome = normalize(safeHomepage);
  if (normalizedHome === normalize(repositoryUrl)) return links;
  if (normalizedHome.startsWith(`${normalize(repositoryUrl).split("/tree/")[0]}#`)) return links;
  if (links.some((entry) => normalize(entry.url) === normalizedHome)) return links;
  return [...links, { label: "Website", url: safeHomepage, icon: "globe" }];
}

function invalid(field: string, expected: string): never {
  throw new AuthorError(`paseo-plugin.json: ${field} must be ${expected}. Fix the field and publish a new release.`);
}

function isRelativePath(value: string): boolean {
  return !/[\\:?#\x00-\x1f\x7f]/.test(value) && value.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

function humanizeId(id: string): string {
  return id.split("/").at(-1)!.split("-").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
}

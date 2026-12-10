import { parseTranslations, mergeTranslations, type ListingTranslations } from "./translations.ts";
import type { ArtifactFiles } from "./artifact-files.ts";
import {
  parsePackageFunding,
  parsePackageJsonFunding,
  resolveFundingWaterfall,
} from "./funding.ts";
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

export interface ResolveMetadataOptions {
  onWarning?: (warning: string) => void;
  onExternalMedia?: (entries: Array<{ field: string; url: string }>) => void;
}

const MANIFEST_ID_PATTERN = /^[a-z][a-z0-9-]*$/;

function isValidBuildCommands(value: unknown): value is string[][] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (command) =>
        Array.isArray(command) &&
        command.length > 0 &&
        command.every((arg) => typeof arg === "string" && arg.trim().length > 0),
    )
  );
}

/** Read metadata at the artifact pin and apply the registry's per-field overrides.
 * npm listings describe themselves with the package description instead of the manifest's.
 * Categories do not determine a plugin's type or its content requirements.
 */
export function resolveMetadata(
  files: ArtifactFiles,
  record: PluginRecord,
  packageDoc?: Pick<VersionDoc, "description" | "homepage" | "funding" | "engines"> | string,
  githubFunding?: readonly PluginFundingLink[],
  options?: ResolveMetadataOptions,
): PluginMetadata {
  const artifact = record.artifact;
  const base = artifact.kind === "git"
    ? `${artifact.remote.replace(/\.git$/, "")}/raw/${artifact.commit}/${artifact.pluginPath ? `${encodePath(artifact.pluginPath)}/` : ""}`
    : `https://cdn.jsdelivr.net/npm/${artifact.package}@${artifact.version}/`;
  const doc = typeof packageDoc === "string" ? { description: packageDoc } : packageDoc;
  return readMetadata(files, record, base, doc, githubFunding, options);
}

function readMetadata(
  files: ArtifactFiles,
  record: PluginRecord,
  base: string,
  doc?: Pick<VersionDoc, "description" | "homepage" | "funding" | "engines">,
  githubFunding?: readonly PluginFundingLink[],
  options?: ResolveMetadataOptions,
): PluginMetadata {
  const text = files.manifest;
  if (text === null) throw new AuthorError("The package does not contain paseo-plugin.json. Include the manifest and publish a new release.");
  let manifest: Record<string, unknown>;
  try {
    const raw: unknown = JSON.parse(text);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error();
    manifest = raw as Record<string, unknown>;
  } catch {
    throw new AuthorError("paseo-plugin.json must be a JSON object. Fix the manifest and publish a new release.");
  }
  const parseManifestMedia = (value: unknown, field: string): string[] => {
    if (!Array.isArray(value)) invalid(field, "an array of image or video paths or HTTPS URLs");
    for (const [index, entry] of (value as unknown[]).entries()) {
      if (
        typeof entry !== "string" ||
        !(entry.startsWith("https://")
          ? mediaKind(entry)
          : isRelativePath(entry) && mediaKind(`${base}${encodePath(entry)}`))
      ) {
        invalid(
          `${field}[${index}]`,
          "an HTTPS image/video URL or a relative path inside the package (png, jpg, jpeg, webp, gif, mp4, webm)",
        );
      }
    }
    return [...(value as string[])];
  };
  const warn = options?.onWarning ?? ((message: string) => {
    console.warn(`${process.env.GITHUB_ACTIONS ? "::warning::" : ""}${message}`);
  });
  const onUnknownField = (fieldPath: string) => {
    warn(`${record.id}: paseo-plugin.json ignores unknown field "${fieldPath}"`);
  };
  if (typeof manifest.id !== "string" || !MANIFEST_ID_PATTERN.test(manifest.id)) {
    invalid("id", "a lowercase identifier matching /^[a-z][a-z0-9-]*$/");
  }
  if (manifest.build !== undefined && !isValidBuildCommands(manifest.build)) {
    invalid("build", "a non-empty array of non-empty command argument arrays");
  }
  const descriptionOverride = record.listing?.description;
  if (descriptionOverride === undefined) {
    if (record.artifact.kind === "git") {
      if (typeof manifest.description !== "string" || !manifest.description.trim()) {
        invalid("description", "a non-empty string");
      }
    } else if (
      manifest.description !== undefined &&
      (typeof manifest.description !== "string" || !manifest.description.trim())
    ) {
      invalid("description", "a non-empty string");
    }
  }
  const parseTranslationMedia = (value: unknown, field: string): string[] => {
    const locale = field.slice("translations.".length, -".media".length);
    if (record.listing?.translations?.[locale]?.media !== undefined) return [];
    return parseManifestMedia(value, field);
  };
  const mergedTranslations = mergeTranslations(
    manifest.translations === undefined
      ? {}
      : parseTranslations(manifest.translations, parseTranslationMedia, onUnknownField),
    record.listing?.translations,
  );
  const name = manifest.name;
  if (name !== undefined && (typeof name !== "string" || !name.trim())) invalid("name", "a non-empty string");
  const icon = manifest.icon;
  if (icon !== undefined && (typeof icon !== "string" || !isRelativePath(icon) || !/\.png$/i.test(icon))) {
    invalid("icon", "a relative PNG path inside the package, such as assets/icon.png");
  }
  const media =
    record.listing?.media !== undefined || manifest.media === undefined
      ? undefined
      : parseManifestMedia(manifest.media, "media");

  let manifestLinks: PluginActionLink[] | undefined;
  if (manifest.links !== undefined) {
    try { manifestLinks = parseActionLinks(manifest.links, "links", onUnknownField); }
    catch (error) { throw new AuthorError(`paseo-plugin.json: ${(error as Error).message}`); }
  }
  let manifestFunding: PluginFundingLink[] | undefined;
  if (manifest.funding !== undefined) {
    try { manifestFunding = parseFundingLinks(manifest.funding, "funding", onUnknownField); }
    catch (error) { throw new AuthorError(`paseo-plugin.json: ${(error as Error).message}`); }
  }
  let manifestRequirements: PluginRequirementsSummary | undefined;
  if (manifest.requirements !== undefined) {
    try { manifestRequirements = parseRequirements(manifest.requirements, "requirements", onUnknownField); }
    catch (error) { throw new AuthorError(`paseo-plugin.json: ${(error as Error).message}`); }
  }

  const assetUrl = (value: string): string => {
    if (value.startsWith("https://")) return value;
    return `${base}${encodePath(value)}`;
  };
  const selectedIcon = record.listing?.icon ?? (icon as string | undefined);
  const selectedMedia = record.listing?.media ?? media ?? [];
  if (options?.onExternalMedia) {
    const externalEntries: Array<{ field: string; url: string }> = [];
    if (record.listing?.media === undefined && media) {
      for (const entry of media) {
        if (entry.startsWith("https://")) externalEntries.push({ field: "media", url: entry });
      }
    }
    for (const [locale, entry] of Object.entries(mergedTranslations)) {
      if (record.listing?.translations?.[locale]?.media !== undefined || !entry.media) continue;
      for (const url of entry.media) {
        if (url.startsWith("https://")) {
          externalEntries.push({ field: `translations.${locale}.media`, url });
        }
      }
    }
    if (externalEntries.length > 0) options.onExternalMedia(externalEntries);
  }
  const translations: ListingTranslations = Object.fromEntries(
    Object.entries(mergedTranslations).map(([locale, entry]) => [
      locale,
      entry.media !== undefined ? { ...entry, media: entry.media.map(assetUrl) } : entry,
    ]),
  );
  if (selectedMedia.length === 0) {
    for (const [locale, entry] of Object.entries(translations)) {
      if (entry.media && entry.media.length > 0) {
        throw new AuthorError(
          `translations.${locale}.media requires non-empty default media so default listings are never empty.`,
        );
      }
    }
  }

  const packageFunding =
    doc?.funding !== undefined
      ? parsePackageFunding(doc.funding)
      : parsePackageJsonFunding(files.packageJson);
  const selectedFunding = resolveFundingWaterfall({
    listing: record.listing?.funding,
    manifest: manifestFunding,
    package: packageFunding,
    github: githubFunding,
  });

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
  const appRange =
    record.listing?.requirements?.app ??
    manifestRequirements?.app;
  const requirements =
    paseoRange || appRange
      ? {
          ...(paseoRange ? { paseo: paseoRange } : {}),
          ...(appRange ? { app: appRange } : {}),
        }
      : undefined;

  return {
    ...(Object.keys(translations).length ? { translations } : {}),
    name: record.listing?.name ?? (name as string | undefined) ?? humanizeId(record.id),
    description: descriptionOverride
      ?? (doc?.description !== undefined ? doc.description.trim() : undefined)
      ?? (typeof manifest.description === "string" ? manifest.description.trim() : ""),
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

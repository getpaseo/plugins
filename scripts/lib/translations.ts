import { parseMedia } from "./media.ts";
import { AuthorError } from "./problems.ts";

export interface ListingTranslationEntry {
  name?: string;
  description?: string;
  media?: string[];
}

export type ListingTranslations = Record<string, ListingTranslationEntry>;

/** English lives in the existing default fields, never in the translations map. */
export function requireTranslationLocale(tag: string): string {
  try {
    if (tag !== "en" && Intl.getCanonicalLocales(tag)[0] === tag) return tag;
  } catch {
    /* Report the same actionable error for malformed and miscased tags. */
  }
  throw new AuthorError(
    `Expected a canonical language tag other than en, such as zh-CN; got ${JSON.stringify(
      tag
    )}.`
  );
}

export function parseTranslations(
  raw: unknown,
  parseMediaValue?: (value: unknown, fieldPath: string) => string[],
  onUnknownField?: (fieldPath: string) => void,
): ListingTranslations {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new AuthorError(
      "translations must be an object keyed by canonical language tags."
    );
  return Object.fromEntries(
    Object.entries(raw).map(([tag, fields]) => {
      requireTranslationLocale(tag);
      if (!fields || typeof fields !== "object" || Array.isArray(fields))
        throw new AuthorError(
          `translations.${tag} must be an object with optional name, description, and media.`
        );
      const result: ListingTranslationEntry = {};
      for (const [field, value] of Object.entries(fields)) {
        if (field === "media") {
          if (parseMediaValue) {
            result.media = parseMediaValue(value, `translations.${tag}.media`);
          } else {
            try {
              result.media = [...parseMedia(value)];
            } catch (error) {
              throw new AuthorError(
                `translations.${tag}.${(error as Error).message}`
              );
            }
          }
          continue;
        }
        if (field !== "name" && field !== "description") {
          const fieldPath = `translations.${tag}.${field}`;
          if (onUnknownField) {
            onUnknownField(fieldPath);
            continue;
          }
          throw new AuthorError(`Unknown field ${fieldPath}.`);
        }
        if (typeof value !== "string" || !value.trim())
          throw new AuthorError(
            `translations.${tag}.${field} must be a non-empty string.`
          );
        result[field] = value.trim();
      }
      return [tag, result];
    })
  );
}

/**
 * Overrides replace only supplied fields, retaining the author's other fields and locales.
 * Explicit empty `media: []` entries are preserved so clients distinguish an opt-out back to
 * default media from an omitted `media` field that can fall back to a base language tag.
 */
export function mergeTranslations(
  author: ListingTranslations = {},
  overrides: ListingTranslations = {}
): ListingTranslations {
  return Object.fromEntries(
    [...new Set([...Object.keys(author), ...Object.keys(overrides)])]
      .map((tag) => [
        tag,
        {
          ...author[tag],
          ...overrides[tag],
        },
      ] as const)
      .filter(([, entry]) => Object.keys(entry).length > 0)
  );
}

/** Discover adjacent files, including locales with an overview but no translated metadata. */
export function overviewTranslationFiles(
  paths: string[],
  stem = "OVERVIEW"
): Array<{ locale: string; path: string }> {
  const prefix = `${stem}.`;
  return paths
    .filter(
      (path) =>
        path !== `${stem}.md` && path.startsWith(prefix) && path.endsWith(".md")
    )
    .flatMap((path) => {
      const locale = path.slice(prefix.length, -3);
      // Auxiliary names such as backup and notes are syntactically valid BCP 47
      // language subtags. The filename convention uses 2/3-letter language codes.
      if (!/^[a-z]{2,3}(?:-[A-Za-z0-9]+)*$/.test(locale) || locale === "en")
        return [];
      try {
        return Intl.getCanonicalLocales(locale)[0] === locale
          ? [{ locale, path }]
          : [];
      } catch {
        return [];
      }
    });
}

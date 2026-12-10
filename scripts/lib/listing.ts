import type { ListingTranslations } from "./translations.ts";
import { readArtifactFiles } from "./artifact-files.ts";
import type { PluginHealth, PluginHealthGrade } from "./health.ts";
import type { PluginRevision } from "./history.ts";
import { requireOverview } from "./overview.ts";
import type { Category } from "./categories.ts";
import { authorOf, type NpmClient, resolveVersion } from "./npm.ts";
import { resolveMetadata, type ResolveMetadataOptions } from "./metadata.ts";
import type {
  PluginActionLink,
  PluginFundingLink,
  PluginRecord,
  PluginRequirementsSummary,
  PluginReviewRecord,
  PluginReviewStatus,
} from "./record.ts";

export interface PluginScorecardSummary {
  health?: { grade: PluginHealthGrade };
  review?: { status: PluginReviewStatus; score: number; noteCount?: number };
}

/** One plugin as the website and app read it. */
export interface PublishedPlugin {
  id: string;
  name: string;
  translations?: ListingTranslations;
  description: string;
  artifact: PluginRecord["artifact"];
  license?: string;
  requirements?: PluginRequirementsSummary;
  repository: PluginRecord["repository"];
  categories: string[];
  author: {
    npm?: string;
    name?: string;
    github: string;
    bio?: string;
    website?: string;
  };
  icon?: string;
  media: string[];
  links?: PluginActionLink[];
  funding?: PluginFundingLink[];
  scorecardSummary?: PluginScorecardSummary;
  submittedAt: string;
  reviewedAt: string;
  /** When the plugin was first listed. Updates keep it. */
  publishedAt: string;
  /** When the pinned version was approved, the same as reviewedAt. */
  updatedAt: string;
  installs?: number;
}

export interface PublishedPluginDetail extends PublishedPlugin {
  readme: string;
  overviewTranslations?: Record<string, string>;
  health?: PluginHealth;
  review?: PluginReviewRecord;
  history?: PluginRevision[];
}

export interface PublishedIndex {
  schemaVersion: 1;
  registry: { name: string; url: string; reviewPolicyUrl?: string };
  generatedAt: string;
  categories: Category[];
  featured: string[];
  plugins: PublishedPlugin[];
}

export function buildScorecardSummary(
  health?: PluginHealth,
  review?: PluginReviewRecord,
): PluginScorecardSummary | undefined {
  if (!health && !review) return undefined;
  return {
    ...(health ? { health: { grade: health.grade } } : {}),
    ...(review
      ? {
          review: {
            status: review.status,
            score: review.score,
            noteCount: review.notes.length,
          },
        }
      : {}),
  };
}

export async function resolvePlugin(
  client: NpmClient,
  record: PluginRecord,
  overview: string | null = null,
  registryOverviewTranslations: Record<string, string> = {},
  githubFunding?: readonly PluginFundingLink[],
  options?: ResolveMetadataOptions,
): Promise<PublishedPluginDetail> {
  const files = await readArtifactFiles(client, record.artifact);
  const readme = requireOverview(files.overview, overview, record.id);
  const overviewTranslations = { ...registryOverviewTranslations, ...files.overviewTranslations };
  const artifact = record.artifact;
  const doc = artifact.kind === "npm"
    ? resolveVersion(await client.packument(artifact.package), artifact.version)
    : undefined;
  const metadata = resolveMetadata(files, record, doc, githubFunding, options);
  const reviewedAt = new Date(record.reviewedAt).toISOString();
  const review = record.review
    ? {
        ...record.review,
        reviewedAt: record.review.reviewedAt
          ? new Date(record.review.reviewedAt).toISOString()
          : reviewedAt,
      }
    : undefined;
  const scorecardSummary = buildScorecardSummary(undefined, review);
  return {
    id: record.id,
    ...metadata,
    artifact,
    ...(doc?.license ? { license: doc.license } : {}),
    repository: record.repository,
    categories: record.categories,
    author: { ...(doc ? authorOf(doc) : {}), github: record.id.split("/")[0] },
    ...(scorecardSummary ? { scorecardSummary } : {}),
    submittedAt: new Date(record.submittedAt).toISOString(),
    reviewedAt,
    publishedAt: new Date(record.publishedAt).toISOString(),
    updatedAt: reviewedAt,
    readme,
    ...(Object.keys(overviewTranslations).length ? { overviewTranslations } : {}),
    ...(review ? { review } : {}),
  };
}

export function summarize(detail: PublishedPluginDetail): PublishedPlugin {
  const {
    readme: _readme,
    overviewTranslations: _overviews,
    health: _health,
    review: _review,
    history: _history,
    ...summary
  } = detail;
  return summary;
}

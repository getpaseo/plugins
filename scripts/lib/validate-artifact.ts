import { readArtifactFiles } from "./artifact-files.ts";
import { resolveMetadata, type ResolveMetadataOptions } from "./metadata.ts";
import { requireOverview } from "./overview.ts";
import type { NpmClient } from "./npm.ts";
import type { PluginRecord } from "./record.ts";

/** Check the pinned artifact without running any plugin code. */
export async function validateArtifact(
  client: NpmClient,
  record: PluginRecord,
  context: { registryOverview?: string | null; overviewRequired?: boolean } & ResolveMetadataOptions = {},
): Promise<string[]> {
  const problems: string[] = [];
  const files = await readArtifactFiles(client, record.artifact);
  const author = files.overview;
  const registry = context.registryOverview ?? null;
  // Intake can leave the overview for the reviewer; publication always requires it.
  if (context.overviewRequired !== false) requireOverview(author, registry, record.id);
  resolveMetadata(files, record, undefined, undefined, {
    onWarning: context.onWarning,
    onExternalMedia: context.onExternalMedia,
  });
  if (record.artifact.kind === "git") return problems;
  const artifact = record.artifact;
  if (record.repository?.commit) {
    const provenance = await client.provenance(artifact.package, artifact.version);
    if (!provenance || provenance.commit !== record.repository.commit) {
      problems.push(`${record.id}: repository.commit is not backed by npm provenance`);
    }
  }
  return problems;
}

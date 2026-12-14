import { existsSync, readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { readArtifactFiles } from "./artifact-files.ts";
import type { NpmClient } from "./npm.ts";
import { type PluginRecord, recordPath, writeRecord } from "./record.ts";
import { git } from "./shell.ts";
import { overviewTranslationFiles } from "./translations.ts";

/** Commit the next pin and its overview handoff, then collect review validation. */
export async function commitBumpForReview(input: {
  client: NpmClient;
  next: PluginRecord;
  version: string;
  validate: () => string | Promise<string>;
  registryRoot?: string;
}): Promise<{ note: string; validation: string }> {
  const { client, next, version, validate } = input;
  const cwd = input.registryRoot ?? process.cwd();
  const directory = join(cwd, "plugins");
  const overviewPath = join(directory, `${next.id}.md`);
  const options = { cwd };
  // Invalid content and source failures stop before the branch or records change.
  const files = await readArtifactFiles(client, next.artifact);
  const author = files.overview;
  const authorTranslations = files.overviewTranslations ?? {};
  git(["checkout", "-B", `bump/${next.id}-${version}`, "origin/main"], options);
  const targetRecordPath = recordPath(next.id, directory);
  writeRecord(next, directory);
  git(["add", targetRecordPath], options);

  const dropOverview = author !== null && existsSync(overviewPath);
  if (dropOverview) git(["rm", "--quiet", overviewPath], options);

  const pluginDir = dirname(targetRecordPath);
  const slug = basename(targetRecordPath, ".json");
  const droppedTranslations = overviewTranslationFiles(readdirSync(pluginDir), slug).filter(
    ({ locale }) => Object.hasOwn(authorTranslations, locale),
  );
  for (const { path } of droppedTranslations) {
    git(["rm", "--quiet", join(pluginDir, path)], options);
  }

  const baseNote = author === null
    ? existsSync(overviewPath)
      ? "This version has no OVERVIEW.md. The registry overview is retained for review and publication.\n\n"
      : "This version has no overview. The reviewer can write the registry overview before publication.\n\n"
    : dropOverview
      ? "This version ships OVERVIEW.md, so the registry's copy is removed in this bump.\n\n"
      : "";
  const translationNote = droppedTranslations.length > 0
    ? `This version ships ${droppedTranslations.map(({ locale }) => `OVERVIEW.${locale}.md`).join(", ")}, so the matching registry translation${droppedTranslations.length === 1 ? " is" : "s are"} removed in this bump.\n\n`
    : "";
  const note = `${baseNote}${translationNote}`;

  git(["commit", "-m", `Bump ${next.id} to ${version}`], options);
  let validation: string;
  try {
    validation = await validate();
  } catch {
    // Command errors can include local paths or credentials; details stay in the log.
    validation = "Inline validation failed. See the Bump workflow log.";
  }
  return { note, validation };
}

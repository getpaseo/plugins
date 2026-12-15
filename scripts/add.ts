// Pins a package or Git repository and writes its record. Used by reviewers after intake.
//   node scripts/add.ts <source> --categories themes,utils [--id dracula] [--submitted-by login] [--submitted-at <ISO timestamp>] [--update]
import { gitRecordId, pinGit } from "./lib/git-artifact.ts";
import { parseSubmissionSource } from "./lib/submission-source.ts";
import { existsSync } from "node:fs";
import { flagString, parseArgs } from "./lib/args.ts";
import { categorySlugs, readCategories } from "./lib/categories.ts";
import { deriveId } from "./lib/id.ts";
import { createNpmClient } from "./lib/npm.ts";
import { pinRecord } from "./lib/pin.ts";
import { artifactKey, parseRecord, readRecords, recordPath, writeRecord } from "./lib/record.ts";

const { positional, flags } = parseArgs(process.argv.slice(2));
const pkg = positional[0]?.replace(/^npm:/, "");
const update = flags.get("update") === true;
const hasCategories = flags.has("categories");
const categories =
  flagString(flags, "categories")
    ?.split(",")
    .map((s) => s.trim())
    .filter(Boolean) ?? [];
if (!pkg || (!update && categories.length === 0) || (hasCategories && categories.length === 0)) {
  console.error(
    "usage: node scripts/add.ts <source> [--categories a,b] [--id id] [--submitted-by login] [--submitted-at <ISO timestamp>] [--version x.y.z] [--commit full-SHA] [--plugin-path path] [--update]",
  );
  process.exit(2);
}

const known = categorySlugs(readCategories());
const source = parseSubmissionSource(pkg);
const packageName = source.kind === "npm" ? source.package : pkg;
const idFlag = flagString(flags, "id");
const pluginPath = flagString(flags, "plugin-path") ?? (source.kind === "git" ? source.pluginPath : undefined);
if (source.kind === "git" && source.pluginPath && pluginPath && source.pluginPath !== pluginPath)
  throw new Error("Conflicting plugin paths");
if (flags.has("commit") && (source.kind !== "git" || !flagString(flags, "commit")))
  throw new Error("--commit requires a full SHA and a GitHub source");

const id = source.kind === "git"
  ? gitRecordId(source.source, pluginPath, idFlag)
  : (idFlag ?? deriveId(packageName));
const key = source.kind === "npm"
  ? artifactKey({ kind: "npm", package: packageName })
  : artifactKey({ kind: "git", remote: source.source, pluginPath });
const existing = readRecords(known);
const duplicate = existing.find((record) => artifactKey(record.artifact) === key || record.id === id);

if (!update && (duplicate || existsSync(recordPath(id)))) {
  console.error(`${pkg} is already listed as "${duplicate?.id ?? id}"; pass --update to update that record`);
  process.exit(1);
}
if (update) {
  if (!duplicate) {
    console.error(`${pkg} is not listed yet; omit --update to add a new record`);
    process.exit(1);
  }
  if (idFlag && duplicate.id !== idFlag && (idFlag.includes("/") || !duplicate.id.endsWith(`/${idFlag}`))) {
    console.error(`${pkg} is listed as "${duplicate.id}", not "${idFlag}"`);
    process.exit(1);
  }
  if (flags.has("submitted-at") && flagString(flags, "submitted-at") !== duplicate.submittedAt) {
    throw new Error("Cannot change submittedAt when updating an existing record");
  }
}

const resolvedCategories = categories.length > 0 ? categories : duplicate!.categories;
const resolvedSubmittedBy = flagString(flags, "submitted-by") ?? duplicate?.submittedBy;
const record = source.kind === "git"
  ? pinGit({
      ...source,
      pluginPath: pluginPath ?? source.pluginPath,
      commit: flagString(flags, "commit"),
      slug: duplicate?.id ?? idFlag,
      categories: resolvedCategories,
      submittedBy: resolvedSubmittedBy,
      submittedAt: duplicate?.submittedAt ?? flagString(flags, "submitted-at"),
      publishedAt: duplicate?.publishedAt,
      listing: duplicate?.listing,
    })
  : await pinRecord(
      createNpmClient(),
      {
        id: duplicate?.id ?? id,
        package: packageName,
        categories: resolvedCategories,
        submittedBy: resolvedSubmittedBy,
        listing: duplicate?.listing,
      },
      {
        version: flagString(flags, "version") ?? (source.kind === "npm" ? source.version : undefined),
        submittedAt: duplicate?.submittedAt ?? flagString(flags, "submitted-at"),
        publishedAt: duplicate?.publishedAt,
      },
    );
parseRecord(record, known);
if (!update && existing.some((item) => item.id === record.id))
  throw new Error(`${record.id} is already listed`);
if (update && record.id !== duplicate!.id)
  throw new Error(`${pkg} resolved to "${record.id}", expected "${duplicate!.id}"`);
const path = writeRecord(record);
console.log(`${path}: ${record.id}`);

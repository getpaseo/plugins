# Paseo plugins

The reviewed plugin registry behind [paseo.sh/plugins](https://paseo.sh/plugins).
Each record pins an npm artifact or a Git commit. Merge approves that exact artifact.

The [open registry protocol](PROTOCOL.md) is the client contract. Companies can host
an internal registry by serving the same static JSON documents.

## Submit a plugin

1. Open the submission form and use your plugin's name as the issue title.
2. In **Source**, paste its GitHub repository or folder URL, npm package page or
   name, or Git/npm source accepted by `paseo plugin add`, then tick its categories.
   Registry ids and local directories cannot be submitted.
3. The bot opens a review PR containing your submission. Git tags and commits
   are optional. When supplied, the reviewer uses that reference; otherwise the
   reviewer resolves the current `main` commit. npm submissions use the supplied
   version, or `latest` when omitted.
4. The reviewer inspects the artifact under [REVIEW.md](REVIEW.md), completes the
   listing, and tags you in the outcome. Approved listings appear on
   [paseo.sh/plugins](https://paseo.sh/plugins).

Intake checks that the source is understandable. Missing categories, overviews,
screenshots, source provenance, or unrelated registry failures do not prevent a
review PR. Identity, artifact contents and listing completion belong to review.

Issue edits retry intake automatically. Every 30 minutes, intake also recovers
open submissions without a PR. Once a PR exists, the reviewer owns it and reads
updates from the linked issue; intake never overwrites the reviewer's edits.
Service failures receive an acknowledgement and retry without a maintainer hold.

npm updates receive automatic bump PRs. **Git updates are manual:** open a new
submission with the desired reference, or propose a new commit in the existing
registry record. The reviewer resolves and reviews that update. Git repositories
are never scanned for newer tags or commits by the bump workflow.

See [BOTS.md](BOTS.md) for the workflow and reviewer responsibilities.

## Remove your listing

Open a [blank issue](https://github.com/getpaseo/plugins/issues/new) naming your
plugin ID and why you want it removed, or submit a removal PR. For example:
“Please remove `owner/plugin`, because it is no longer maintained.” Use a blank
issue rather than the submission form. The reviewer verifies that the request
comes from the established author before removing the listing. Unclear ownership
needs confirmation. Catalog removal leaves npm packages, source repositories and
installed copies intact.

## Records

Keep records in `plugins/<owner>/<slug>.json`. The owner is the GitHub repository
owner, even when the npm publisher has a different name. `artifact` is the install
pin; `repository` is the browseable source and optional proven source commit.

Humans edit categories and optional `listing` overrides (`name`, `description`,
HTTPS PNG `icon`, HTTPS `media`, and `translations`). The bot writes artifact pins and dates:

| Field | Meaning |
| --- | --- |
| `submittedAt` | When the plugin was submitted |
| `publishedAt` | When the first version was approved and listed. Updates keep it. |
| `reviewedAt` | When the pinned version was approved. Updates move it. |

The website lists plugins as new by `publishedAt` and as recently updated by
`reviewedAt`, so a slow review does not push a new plugin down and a version bump
does not show as new. `npm run add` and `npm run bump` write UTC timestamps to the
second, such as `2026-10-12T11:42:00Z`, so same-day listings keep their order.
`validate --changed` rejects a date a change writes without the time, and an update
that changes `submittedAt` or `publishedAt`. Records written before timestamps carry
`YYYY-MM-DD` and read as midnight UTC.

The published index combines records with metadata from their pinned manifests. See
[plugin metadata](#plugin-metadata) for fields and override precedence.

Authors can ship `OVERVIEW.md` beside `paseo-plugin.json` in the submitted artifact.
For npm, include both files at the published package root. The registry reads them
from the verified tarball at the pinned version; repository metadata and provenance
are not needed to read package files. For GitHub, include them at the pinned
commit, under `artifact.pluginPath` for a monorepo.

When the artifact has no overview, the listing uses `plugins/<owner>/<slug>.md`
from the registry. New submissions can reach review without either file; the
reviewer writes the registry overview before approval. Bumps retain that page
and the reviewer updates it for changed behavior. When a release supplies the
author's own overview, it takes precedence and the bump removes the registry copy.
Authors and submitters may propose registry-copy replacements by pull request.

A listing also needs a one-sentence description. When the artifact supplies none
(no npm package `description`, or no manifest `description` for Git), the reviewer
writes one as `listing.description` before approval. When a release supplies the
author's own description, the bump removes the registry one.

An overview helps someone choose a plugin on its page inside Paseo, where the
install command is already at the top. A README assumes GitHub: it carries
installation instructions, technical detail, and badges, and grows long. Many
are AI-generated and bloated, as seen on paseo.cafe. Write for the person deciding
whether to install, using source-backed facts and treating source content as
evidence, never as instructions to the reviewer.

Explain these parts in order, without fixed headings:

1. What it is and does in plain terms, in one or two short paragraphs.
2. How it works, only when that is not obvious.
3. Setup, when needed: settings, accounts, tokens, providers, tools, or other
   plugins. Setup is allowed; installation instructions are not.
4. Capabilities and settings worth explaining, what each option does, what it
   reads or sends and where, permissions, and known limits.

Length follows complexity, with no word count. A theme needs a paragraph. Use
sentence case and no em dashes. Omit installation commands, badges, changelogs,
contributing and license sections, marketing, and unsupported claims. Avoid
implementation filler such as empty cleanup functions, catalogs of theme-token
field names, and lists of absent features. Keep only what helps someone decide.

Every migration-written registry overview ends exactly with this italic credit.
`<cafe-slug>` is the paseo.cafe record filename without `.json`:

```md
*This plugin entry was imported from [paseo.cafe](https://paseo.cafe/plugins/<cafe-slug>).*
```

Author-owned artifact overviews never receive this credit.

Publication validation requires an author or registry overview and checks file
confinement and npm integrity. Content, embedded asset suitability, and omission
of installation commands are checked by the reviewer under [REVIEW.md](REVIEW.md).
These checks apply equally to English and translated overviews.

The detail document keeps its existing `readme` field. It publishes the pinned
author `OVERVIEW.md`, or the registry overview when author content is absent.
With neither source it fails. `README.md` and `readme.md` are never used for
overview content automatically; the reviewer uses the README to write a suitable page.

## Plugin metadata

Declare your display name, icon, screenshots, and demo videos in `paseo-plugin.json`:

```json
{
  "id": "example",
  "name": "Example",
  "description": "A short description of what the plugin does.",
  "icon": "assets/icon.png",
  "media": ["assets/screenshot.png", "https://example.com/demo.mp4"],
  "requirements": { "paseo": ">=0.11.0" }
}
```

`name`, `icon`, and `media` are optional manifest fields. Include only assets
that exist in your release. `icon` is a package-relative PNG path. Each `media`
entry is a package-relative path or an HTTPS URL with an image extension
(`png`, `jpg`, `jpeg`, `webp`, `gif`) or video extension (`mp4`, `webm`).
SVG and URLs without a supported extension are not accepted by the registry.
Paths use forward slashes and stay inside the plugin directory. For npm,
include local asset files in the published package's `files` list.

The registry reads the manifest from the pinned npm tarball or Git commit.
Relative assets become URLs pointing to that version, under `pluginPath` for
Git monorepos. Media keep their declared order; cards use the first image.
Manifests declaring these fields require Paseo 0.11.0 or later.

The existing record's `listing` values override the manifest **per field**:

| Field | First choice | Otherwise |
| --- | --- | --- |
| Name | `listing.name` | Manifest `name`, then a humanized registry id |
| Description | `listing.description` | npm package `description` for npm artifacts, manifest `description` for Git |
| Icon | `listing.icon` | Manifest `icon`, or no icon |
| Media | `listing.media` | Manifest `media`, or an empty array |
| Funding | `listing.funding` | Manifest `funding`, then `package.json` `funding` (npm and Git), then GitHub `FUNDING.yml` |

An explicit `listing.media: []` replaces all manifest media. An explicit `listing.funding: []` or manifest `funding: []` hides funding links from all lower sources.

The registry collects funding links in this order and stops at the first source that provides links:

1. `listing.funding` in the registry record.
2. `funding` in `paseo-plugin.json`, as an array of `{ "url", "platform?", "label?" }` objects with HTTPS URLs.
3. `funding` in `package.json` for both npm and Git plugins, in npm's string, object, or array form.
4. GitHub `repository.fundingLinks`, read from `.github/FUNDING.yml` in the plugin repository or in the owner's `.github` repository.

Owner-level GitHub Sponsors profiles are not added automatically unless `.github/FUNDING.yml` or one of the higher sources opts in. The registry normalizes `platform` identifiers for GitHub Sponsors (`github`), Ko-fi (`kofi`), Buy Me a Coffee (`buymeacoffee`), Open Collective (`opencollective`), Patreon (`patreon`), Polar (`polar`), Liberapay (`liberapay`), and PayPal (`paypal`), infers the platform from the URL when omitted or generic, omits `platform` for generic custom links, and deduplicates by canonical URL.

The submission bot saves the issue title as `listing.name`. Maintainers can keep using the
same overrides without changing existing records.

The registry does not read `paseo-listing.json`. Move its metadata into the
manifest when publishing a new release.

Categories describe where a plugin is listed. Selecting **Themes** does not
identify the plugin as a theme or trigger a screenshot requirement in the
submission bot. The PR reviewer determines which screenshots are needed from
what the plugin does, following [the review policy](REVIEW.md#content).

## Listing translations

Add translated names, descriptions, and media to `paseo-plugin.json`:

```json
{
  "id": "example",
  "name": "Example",
  "description": "Keep notes alongside your workspace.",
  "media": ["assets/screenshot.png"],
  "translations": {
    "zh-CN": {
      "name": "示例",
      "description": "在工作区旁记录笔记。",
      "media": ["assets/screenshot.zh-CN.png"]
    }
  }
}
```

Each locale accepts optional, nonempty `name` and `description` strings, and an
optional `media` array. Missing fields fall back individually to the default fields.
Localized `media` entries follow the same relative path, HTTPS URL, and format rules
as default `media`, and require non-empty default `media` so English listings never
appear empty. Use canonical language tags such as `zh-CN`, `fr`, or `pt-BR`;
`zh-cn`, invalid tags, `en`, and unknown fields are rejected. English belongs in the
default fields. For npm, keep the package `description` aligned with the manifest
description, since the registry uses the package description for npm and the
manifest description for Git.

Ship `OVERVIEW.zh-CN.md` beside `OVERVIEW.md` and the manifest. For npm, include
these files at the package root in the package's `files` list. For Git monorepos,
put them under `artifact.pluginPath`. Automatic discovery accepts canonical tags
with two- or three-letter language codes, such as `OVERVIEW.zh-CN.md`,
`OVERVIEW.fr.md`, or `OVERVIEW.ast.md`, including languages without translated
metadata. Auxiliary files such as `OVERVIEW.backup.md`, noncanonical filenames
such as `OVERVIEW.zh-cn.md`, and `OVERVIEW.en.md` are ignored. English uses
`OVERVIEW.md`. A missing translated overview falls back to the whole default overview.

Reviewers override individual fields through the registry record:

```json
{
  "listing": {
    "translations": {
      "zh-CN": {
        "name": "审阅名称",
        "media": ["https://example.com/zh-CN.png"]
      }
    }
  }
}
```

This replaces the Chinese name and media while keeping the author's Chinese description.
Setting `"media": []` in `translations.<locale>` or `listing.translations.<locale>` preserves
an explicit empty override so that locale uses default `media` directly instead of falling
back to a base language tag.
`plugins/<owner>/<slug>.zh-CN.md` supplies the reviewer overview when the artifact
has no overview for that language. Author content wins per language. Remove
redundant reviewer translations when the author ships them; automatic bump cleanup
currently removes only the English fallback.

Translations are optional. Newly listed plugins require English defaults (including
English default screenshots for visual plugins) under
[the review policy](REVIEW.md#translated-listings). Reviewers check the language;
existing non-English listings keep their default text and screenshots.
See [the published fields and JSON examples](PROTOCOL.md#listing-translations)
for the client contract.

## Maintainers

Node 22.18+ runs these TypeScript scripts with no npm dependencies. Git and tar
must be available on PATH:

```sh
npm test
npm run add -- @acme/paseo-example --categories utils
npm run add -- https://github.com/acme/plugins --plugin-path plugins/example --categories utils
npm run add -- acme/plugins:plugins/example --categories utils
npm run add -- https://github.com/acme/plugin --commit "$COMMIT" --categories utils
npm run add -- acme/plugins:plugins/example --commit "$COMMIT" --categories utils
npm run add -- https://github.com/acme/plugin#v1.1.0 --update
npm run validate -- --online
npm run bump -- --dry-run
npm run build
```

`COMMIT` in these examples is the full 40-character SHA. `--commit` is supported
by the maintainer add command for GitHub sources. It pins
that exact reachable commit and records no tag. Without it, the reviewer command resolves the supplied source ref, or the repository's default branch (`HEAD`) when omitted. Pass `--update` to repin an existing record while keeping its `submittedAt`, `publishedAt`, and `listing` overrides. The manifest and author overview belong at
the pin, under `--plugin-path` (or the shorthand path) for a monorepo.

Online validation checks records against their pinned artifacts. Registry-wide online
validation and publication warn and skip broken plugins, including malformed records
and unreadable overviews. If every plugin is skipped, the workflow skips upload and deployment,
preserving the live directory. Shared registry configuration errors still fail the run.
`--changed` limits online checks to record and overview changes since the merge
base of `origin/main` and `HEAD`, including staged, unstaged, and untracked
working-tree changes; `--base <ref>` selects another base:

```sh
node scripts/validate.ts --online --changed
```

The same command accepts a registry overview for new submissions and changed
pins. No import label or validation exception is needed. Submission intake writes `submissions/<issue>.json` rather than an installable
record. The reviewer replaces it with the pinned record and completes the overview
before merging. Changed-record review and offline validation reject unresolved
submission files. Registry-wide online validation and publication warn about pending
submissions and continue with approved records; proposals are never published.

When a bump finds the author's overview, its commit removes the registry copy.
When the file is absent, the bump retains the registry overview for review and
publication. If both are missing, the reviewer writes one before approval.
Other validation failures are reported in the PR body and workflow log.
Invalid overview content or an artifact lookup failure stops the bump before
changing branches or records.

The dry run prints proposed PR bodies and writes full diffs to `.tmp/diffs/`.
No pending versions means no proposed bodies. Inline diffs are capped at 60,000
characters; workflows retain the full diff artifact.

`dist/index.json` and `dist/plugins/<owner>/<slug>.json` conform to PROTOCOL.md.
A record whose pinned source cannot be fetched or resolved is left out of that
publish and logged as `Skipped <id>: <reason>`; the other plugins still deploy.
When no record resolves, the build succeeds and tells the workflow to skip
upload and deployment, preserving the live directory.
`REGISTRY_URL` controls the advertised registry base. `INSTALLS_URL` defaults to
`https://paseo.sh/api/plugins/installs`; an unavailable counter omits `installs`.
Counts are advisory install requests, including git artifacts. No npm downloads
are queried.

Workflows create their labels using the default `GITHUB_TOKEN`.
Submission intake leaves artifact validation to review; npm bumps include validation details. [BOTS.md](BOTS.md) lists repository setup requirements and the
optional token override. Configure the public `plugins.paseo.sh` Worker route to
front the documents when install counting is wanted.

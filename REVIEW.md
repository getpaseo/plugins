# Review policy

The registry helps authors publish useful plugins and helps Paseo users install reviewed
artifacts. Reviewers complete the listing work they can do themselves and check the artifact
for malicious, deceptive, or seriously unsafe behavior. Ordinary submissions should move
through to approval once concrete requirements are met.

This file defines acceptance for human reviewers and the review bot. Read it from main.
The bot's operating prompt defines how it carries out the work. Editorial preferences and
hypothetical improvements are not additional acceptance requirements.

## From submission to review

Intake is a sanity check that opens a PR with `submissions/<issue>.json`.
Read the linked issue and use the supplied Git reference when present. Otherwise
resolve the current `main` commit during review. A tag or commit is not required
from the author. Record the exact reviewed commit before approval.

The reviewer creates or updates the plugin record, completes categories and
listing content, and removes the submission file before final validation and
merge. A submission for an existing Git plugin can request a manual update.
Git updates are never automatically bumped. npm updates can be proposed by the
bump workflow.

## The artifact is the product

Review exactly what the record installs, without executing it:

- npm: download the tarball at `artifact.resolved`, verify its SHA-512 against
  `artifact.integrity`, and confirm the version and integrity with npm.
- Git: inspect the tree at `artifact.commit` on `artifact.remote`, under
  `artifact.pluginPath` when present. Confirm the commit exists and a recorded tag
  still identifies it.

An npm package does not require a GitHub source repository, a reachable npm `gitHead`,
or a source-comparison result. Inspect the published package itself. Optional repository
material can help explain it; missing repository material and differences caused by
publishing are not independent blockers.

Never install, build, import, require, or run plugin code or its dependencies during review.
Fetching, extracting, reading and comparing artifacts, and viewing static listing images,
are allowed. Run trusted registry validation, not scripts supplied by a plugin or changes
to registry machinery supplied by a PR.

For bumps, independently extract and compare the old and new artifacts. Apply content checks
to the changes and the behavior those changes affect. Do not present existing behavior as
a newly introduced problem. Complete the necessary inspection before approving.

## Concrete acceptance requirements

The record must identify the intended plugin and install the exact reviewed artifact.
Check the pin, integrity, manifest, package metadata, plugin path and required entry files.
Use submission identity, package provenance where available, and registry ownership data
to check attribution and permission to submit. A repository source checkout is not required
to inspect an npm package.

Review install and build commands and every script they invoke. Dependency installation
must use a lockfile that fixes the dependency tree; inspect its resolved sources and
integrity information in the package manager's format. An installation that needs a
lockfile but does not include one is a concrete packaging blocker. Host-provided libraries
and development-only dependencies do not create an installation requirement. Read lifecycle
scripts that would execute; do not execute them yourself. Build commands must have an
understandable purpose and operate on the reviewed inputs.

Every published listing needs an accurate overview and a one-sentence description.
Visual plugins need suitable media, as described below. The reviewer can supply or correct these in the registry PR.

Run the registry validator against the completed proposal. A validator failure is evidence
to understand, not an instruction to pass its diagnostics to an author. Distinguish an
artifact defect, a registry edit you can complete, and a factory implementation that
conflicts with this policy. Record a factory conflict for correction without treating it
as an author obligation or silently bypassing publication checks.

## Security review

Judge access and execution against what the plugin does. Inspect:

- Dependencies and preparation scripts: their purpose, resolved origin, installation
  behavior, and unexplained or deceptive additions.
- Network requests: destinations, data sent, credential attachment, and what initiates them.
- Credentials and environment: secrets, configuration, keychain and other-plugin storage
  reads, their use, and where the data goes.
- Filesystem operations: what is read, written or deleted and the user's control over it.
- Execution: subprocesses, shell construction, eval, generated or remote code, and the
  path from external input to execution.
- Runtime software installation: what is downloaded or installed, from where, and the
  user's explicit confirmation. The overview must explain these actions.
- Readability: whether the artifact can be meaningfully inspected, including bundled
  code and any supporting source maps or source that is available.

Record concrete harmful behavior, such as credential theft, concealed data transmission,
code injection, unprompted remote execution, or destructive actions outside the plugin's
purpose. Explain the input or action that triggers it and the resulting effect. Intentional
subprocesses, service connections, configuration reads and media requests are assessed in
context. Their presence, or a preference for a different implementation, is not a finding
by itself. Do not require a fixed network allowlist as a general condition of listing.

Source unavailability does not establish malice. If code cannot be adequately inspected,
state the specific obstacle and what evidence is missing. Do not claim either a completed
security review or a confirmed exploit from a scan alone.

### Structured review scorecard

When approving a new submission or version bump, write a `review` block onto
`plugins/<owner>/<slug>.json` so Paseo's website and app display what you checked and what
capabilities the plugin uses:

```json
"review": {
  "status": "passed",
  "score": 4,
  "reviewUrl": "https://github.com/getpaseo/plugins/pull/1842",
  "platforms": ["desktop", "web", "ios", "android"],
  "notes": [],
  "passed": [
    { "id": "integrity", "summary": "Artifact matches pinned npm SHA-512 integrity hash." },
    { "id": "obfuscation", "summary": "No obfuscation detected." }
  ],
  "capabilities": [
    {
      "id": "cap.subprocesses",
      "label": "Local commands",
      "summary": "Runs git commands on the daemon host before creating worktrees.",
      "details": "Calls execFile(\"git\", ...) without a shell in src/server/fresh-worktrees.ts."
    }
  ]
}
```

- `status` is `"passed"` (score `4`) when checks pass with no caveats, or `"passed_with_notes"`
  (score `2` or `3`) when non-blocking caveats or inspection limits remain (list them in `notes`).
- Keep `capabilities` neutral and separate from `notes`. Purposeful capabilities (running
  subprocesses, reading workspace files, accessing multiple connected hosts, calling external APIs)
  are factual disclosures and never lower `score` or turn `"passed"` into `"passed_with_notes"`.
- Keep each `summary` to one plain sentence and put file paths, APIs, or technical evidence inside
  optional `details` (collapsed until expanded by the user).
- Automatic bump PRs clear `review` when repinning so every new artifact receives a fresh review
  before merge.

## Complete the listing

Use the submission, PR discussion, artifact, README, available documentation and assets to
understand the author's intent and finish the registry work. Reviewers may modify the
record, its listing metadata, and its registry overview on the submission or bump branch.
Use verified information, preserve the plugin's identity and behavior, and review any newly
selected artifact before approving it.

Make the edits you own rather than handing routine registry work back to the author.
Request author involvement only when necessary information or an artifact change is outside
your authority. Account for what the author has already supplied before asking for more.

A plugin review covers one record and its overview. Changes to registry scripts, workflows,
policy, categories or other registry infrastructure belong to repository maintenance and
are not merged through the plugin-review process.

## Images and media

Themes, workspace panels and other visual plugin interfaces need at least one image showing
that interface. Plugins without a visual interface do not need screenshots. Judge the
plugin's behavior, not its category label.

Use suitable assets already available in the author's material when completing a listing.
Decide whether they show the plugin clearly and are suitable for its page; routine image
selection and presentation judgments belong to the reviewer. Improving an already adequate
image is advice for a later release, not a reason to hold this one.

Check the actual images, not just file metadata or the first thumbnail. Every icon and
screenshot must accurately represent this plugin and its own features. Images that show
the wrong plugin, copy another listed plugin's icon or promo graphics (including in a
fork), or are broken, blank, or misleading are blockers — not adequate images to defer
to a later release.

Registry media entries follow the metadata format: HTTPS image URLs with png, jpg, jpeg,
webp or gif extensions, or mp4/webm video URLs, case-insensitively. They must resolve with
the corresponding image or video content type. SVG is not accepted. The first image is
the card thumbnail. Apply registry `listing` overrides after manifest metadata.
These listing-format requirements do not impose a network policy on the plugin's runtime.

Localized screenshots use `translations.<locale>.media` in `paseo-plugin.json` or
`listing.translations.<locale>.media` in the registry record. They follow the same URL,
extension, and content-type rules as default `media`. Setting
`listing.translations.<locale>.media` to `[]` clears a manifest override back to default
`media`. The validator rejects non-empty localized `media` when default `media` is empty.

When no suitable image is available for a visual plugin, explain exactly what the author
must supply, where it belongs and in what format, linking to the
[publishing guide's media instructions](https://paseo.sh/docs/plugins/publishing#icons-and-screenshots).
Do not ask the maintainer to select or judge ordinary screenshots.

## Overview

The overview helps someone decide whether to install the plugin inside Paseo. Installation
is already provided by the listing page. Explain purpose, necessary setup, useful capabilities,
data access, permissions and meaningful limitations. Setup for accounts, tokens or external
tools belongs here; commands to install the plugin do not.

Use the author's `OVERVIEW.md` shipped beside `paseo-plugin.json` when present.
When it is absent, use `plugins/<owner>/<slug>.md` in the registry. If neither
exists, write the registry overview using the README and verified review findings.
Do not copy the README wholesale, invent behavior or require a new plugin release
solely to supply this page.

New submissions may enter review without an overview; complete the page before
approval. Bumps keep using the registry overview until the artifact supplies its own.
Review and update the registry text when the plugin's behavior changes. When the
author supplies an overview, it takes precedence and the redundant registry copy
can be removed. A registry copy does not override an existing author overview.

Judge the displayed page. Offer ordinary editorial improvements as next-release
advice instead of creating an unused registry copy or holding publication for it.
Existing import credits describe the original import and are not added to newly
reviewed plugins.

Length follows complexity. A theme may need one paragraph; a provider with setup and data
access may need more. Use plain factual language. Omit installation instructions, badges,
changelogs, contributing and license sections, marketing, and implementation detail that
does not help someone choose.

Tell the author when you wrote or edited the registry overview and recommend shipping
their own in the next release. Explain that it is written for the listing page, where installation
is already shown. Link to the
[publishing guide's overview guidance](https://paseo.sh/docs/plugins/publishing#your-listing-page)
for its format. An imperfect supplied overview is editorial work, not an automatic rejection.

### Translated listings

Newly listed plugins need English default names, descriptions, and overviews.
Newly listed visual plugins also need English default screenshots in `media`.
Check text and screenshot language during review. The validator does not detect
language in prose or images. Existing published listings keep their current default
text and screenshots, including non-English text and screenshots. Translations are
optional.

If a submission includes both English and localized images (such as `zh-CN`) in
`media`, keep the English images in `listing.media` and move the localized images
into `listing.translations["zh-CN"].media`. If a submission has only localized
screenshots (such as Chinese screenshots), preserve them for
`translations.<locale>.media` and ask the author for at least one English default
screenshot. For Chinese submissions, link
[the Chinese publishing guide's media instructions](https://paseo.sh/zh-CN/docs/plugins/publishing#icons-and-screenshots)
(`publishing.zh-CN.md`).

Review each supplied translation and its linked assets under the same content
requirements as English. Read `translations` and `OVERVIEW.<locale>.md` from the
reviewed artifact. Use `listing.translations` to correct individual fields (including
`media`, or `[]` to clear localized media back to default `media`) and
`plugins/<owner>/<slug>.<locale>.md` to fill an overview missing from that language.
Author overviews take precedence per language. See
[authoring and override examples](README.md#listing-translations).

## Outcomes and communication

Approve and merge once the artifact review is complete, hard requirements are met and the
listing is ready. Approval is the expected outcome for useful, legitimate plugins. Complete
reasonable registry edits first; do not turn optional improvements into conditions.

Request changes only for a concrete blocker that genuinely needs the author. State why it
blocks publication and the exact action, data, location and format needed to resolve it.
Link the relevant publishing documentation. A list of technical findings is not a request
the author can act on.

Reserve `needs-maintainer` for credible malicious behavior, a serious safety concern, or a
decision about an already published unsafe version that exceeds the reviewer's authority.
State the evidence and the decision needed. Routine editorial judgments, incomplete work,
optional improvements and speculative concerns are not maintainer decisions. Delist only
on a verified author request under Catalog removal below.

Clearly malicious or deceptive submissions may be closed with the evidence and a concise
explanation. For a serious unresolved safety concern, hold publication and ask the maintainer
the specific safety decision. Never describe uncertainty as proof of malicious intent.

Every completed review gets one concise author-facing outcome message on the PR, including
approvals. Say what happened, what registry edits were made, and what the author needs to do.
If nothing is required now, make that clear and separate any useful next-release advice
from requirements. For workflow-created PRs, notify the human submitter on the linked
submission issue with a short outcome and a link to the full PR review.

Put audit evidence in a collapsed `Review data` block: reviewed artifact and commit,
integrity, inspected scope, installation and dependencies, access and execution findings,
listing edits, and remaining uncertainty. Keep the author-facing part easy to scan.
When a maintainer decision is necessary, end with `For the maintainer:` and short questions.

The purpose of these rules is to get legitimate plugins published safely and reduce work
for authors and maintainers. The reviewer owns completion and ordinary judgment. Apply that
purpose when instructions overlap; escalate concrete serious risks, not the smallest doubt.


## Notify the submitter

Mention the human submitter with `@login` in every public review outcome,
including approval. Use the linked submission issue's author, or the recorded
`submittedBy` for bumps. An automation account that opened the PR is not the
human submitter. Read the issue and PR replies before posting an outcome.

## Catalog removal

An author can request removal by PR or a short issue naming the plugin ID and
reason. Verify the requester's GitHub account ID from the API against the author
of the accepted original submission issue or PR, or the current author established
by a maintainer-confirmed transfer. Check this against current registry ownership
evidence. A matching username, directory name or `submittedBy` alone does not
establish authorship.
Missing or conflicting evidence stops automatic removal; request confirmation
from the established author or a maintainer decision. Another user's request
cannot authorize removal.

For a verified request, reuse an existing removal PR or create one linked to the
issue. Remove only that plugin's record, registry overviews (including translations)
and featured entry if present. Run trusted registry validation and merge only the
reviewed head after required checks pass. Removal needs no plugin artifact review.
Confirm publication before reporting the listing removed. This removes the catalog
listing only, not npm packages, source repositories or installed copies.

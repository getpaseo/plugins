import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { readArtifactFiles } from "./artifact-files.ts";
import { resolvePlugin, summarize } from "./listing.ts";
import { createNpmClient } from "./npm.ts";
import type { PluginRecord } from "./record.ts";
import { AuthorError } from "./problems.ts";
import { validateArtifact } from "./validate-artifact.ts";

function fixture(
  t: TestContext,
  kind: "npm" | "git",
  manifest: unknown,
  listing?: PluginRecord["listing"],
  overviews: Record<string, string> = {},
  links: string[] = [],
  packageJson?: Record<string, unknown> | string,
) {
  const root = mkdtempSync(join(tmpdir(), "registry-manifest-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const pluginPath = kind === "npm" ? "package" : "plugins/example";
  const plugin = join(root, pluginPath);
  mkdirSync(join(plugin, "assets"), { recursive: true });
  writeFileSync(join(plugin, "paseo-plugin.json"), JSON.stringify(manifest));
  writeFileSync(join(plugin, "OVERVIEW.md"), "A theme for focused work.");
  if (packageJson !== undefined) {
    writeFileSync(
      join(plugin, "package.json"),
      typeof packageJson === "string" ? packageJson : JSON.stringify(packageJson),
    );
  }
  for (const [name, body] of Object.entries(overviews)) writeFileSync(join(plugin, name), body);
  writeFileSync(join(root, "outside.md"), "Outside plugin");
  for (const name of links) { rmSync(join(plugin, name), { force: true }); symlinkSync(join(root, "outside.md"), join(plugin, name)); }
  // This obsolete file must never influence the listing.
  writeFileSync(join(plugin, "paseo-listing.json"), JSON.stringify({ name: "Wrong name", media: ["https://wrong.test/wrong.png"] }));
  for (const path of ["icon.png", "screen shot.PNG", "demo.mp4"]) writeFileSync(join(plugin, "assets", path), "fixture asset");
  const remote = "https://github.com/acme/manifest.git";
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q");
  if (kind === "npm") {
    writeFileSync(join(plugin, "paseo-plugin.json"), '{"name":"Repository name"}');
    writeFileSync(join(plugin, "OVERVIEW.md"), "Repository overview.");
  }
  git("add", ".");
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "published");
  const commit = git("rev-parse", "HEAD");
  for (const name of Object.keys(overviews)) writeFileSync(join(plugin, name), "Unreviewed translation");
  // HEAD is deliberately different from the pinned manifest and assets.
  writeFileSync(join(plugin, "paseo-plugin.json"), '{"name":"Unreleased"}');
  git("add", ".");
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "unreleased");
  const keys = ["GIT_CONFIG_COUNT", "GIT_CONFIG_KEY_0", "GIT_CONFIG_VALUE_0"];
  const previous = keys.map((key) => process.env[key]);
  process.env.GIT_CONFIG_COUNT = "1";
  process.env.GIT_CONFIG_KEY_0 = `url.file://${root}.insteadOf`;
  process.env.GIT_CONFIG_VALUE_0 = remote;
  t.after(() => keys.forEach((key, i) => {
    if (previous[i] === undefined) delete process.env[key]; else process.env[key] = previous[i];
  }));
  writeFileSync(join(plugin, "paseo-plugin.json"), JSON.stringify(manifest));
  writeFileSync(join(plugin, "OVERVIEW.md"), "A theme for focused work.");
  for (const [name, body] of Object.entries(overviews)) writeFileSync(join(plugin, name), body);
  const archive = execFileSync("tar", ["-czf", "-", "-C", root, pluginPath]);
  const pkgFunding =
    typeof packageJson === "object" && packageJson !== null ? packageJson.funding : undefined;
  const doc = {
    name: "@acme/example",
    version: "1.0.0",
    description: "Package description",
    ...(pkgFunding !== undefined ? { funding: pkgFunding } : {}),
    dist: {
      tarball: "https://registry.npmjs.org/example/-/example-1.0.0.tgz",
      integrity: `sha512-${createHash("sha512").update(archive).digest("base64")}`,
    },
  };
  const client = createNpmClient(async (input) => {
    const url = String(input);
    if (url === doc.dist.tarball) return new Response(archive);
    if (url === "https://registry.npmjs.org/@acme/example") return Response.json({
      name: doc.name, "dist-tags": { latest: "9.0.0" }, versions: { "1.0.0": doc }, time: {},
    });
    throw new Error(`Unexpected request: ${url}`);
  });
  const record: PluginRecord = {
    id: "acme/example", categories: ["themes"], listing,
    artifact: kind === "npm"
      ? { kind, package: doc.name, version: doc.version, resolved: doc.dist.tarball, integrity: doc.dist.integrity }
      : { kind, remote, commit, pluginPath },
    repository: { url: "https://github.com/acme/manifest" },
    submittedAt: "2026-10-07", publishedAt: "2026-10-07", reviewedAt: "2026-10-07",
  };
  const base = kind === "npm" ? "https://cdn.jsdelivr.net/npm/@acme/example@1.0.0/"
    : `https://github.com/acme/manifest/raw/${commit}/${pluginPath}/`;
  const detail = (
    githubFunding?: PluginRecord["listing"] extends infer L ? L extends { funding?: infer F } ? F : never : never,
    onWarning?: (warning: string) => void,
  ) =>
    resolvePlugin(client, record, "Imported overview", {}, githubFunding, { onWarning });
  const validate = (onWarning?: (warning: string) => void) =>
    validateArtifact(client, record, { registryOverview: "Imported overview", onWarning });
  return { record, client, detail, validate, base };
}

for (const kind of ["npm", "git"] as const) {
  test(`${kind}: publication and validation read metadata from the pinned manifest`, async (t) => {
    const f = fixture(t, kind, {
      id: "example", name: "Author name", description: "Manifest description", icon: "assets/icon.png",
      media: ["assets/demo.mp4", "assets/screen shot.PNG"], futureField: true,
    });
    const detail = await f.detail();
    assert.equal(detail.readme, "A theme for focused work.");
    assert.equal(detail.name, "Author name");
    assert.equal(detail.icon, `${f.base}assets/icon.png`);
    assert.deepEqual(detail.media, [`${f.base}assets/demo.mp4`, `${f.base}assets/screen%20shot.PNG`]);
    assert.equal(detail.description, kind === "npm" ? "Package description" : "Manifest description");
    assert.deepEqual(await f.validate(), []);
  });

  test(`${kind}: registry overrides win per field and unused manifest files need not exist`, async (t) => {
    const f = fixture(t, kind, { id: "example", name: "Author name", description: "Manifest description", icon: "missing.png", media: ["missing.png"] }, {
      name: "Maintainer name", description: "Maintainer description", icon: "https://example.test/override.png", media: [],
    });
    f.record.categories = ["utils"];
    const detail = await f.detail();
    assert.equal(detail.name, "Maintainer name");
    assert.equal(detail.description, "Maintainer description");
    assert.equal(detail.icon, "https://example.test/override.png");
    assert.deepEqual(detail.media, []);
  });

  test(`${kind}: overriding only the name preserves manifest icon and media`, async (t) => {
    const f = fixture(t, kind, { id: "example", name: "Author name", description: "Manifest description", icon: "assets/icon.png", media: ["assets/screen shot.PNG"] }, { name: "Issue title" });
    const detail = await f.detail();
    assert.equal(detail.name, "Issue title");
    assert.equal(detail.description, kind === "npm" ? "Package description" : "Manifest description");
    assert.equal(detail.icon, `${f.base}assets/icon.png`);
    assert.deepEqual(detail.media, [`${f.base}assets/screen%20shot.PNG`]);
  });

  test(`${kind}: an explicit empty media override is preserved regardless of category`, async (t) => {
    const f = fixture(t, kind, { id: "example", description: "Manifest description", media: ["assets/screen shot.PNG"] }, { media: [] });
    assert.deepEqual((await f.detail()).media, []);
    assert.deepEqual(await f.validate(), []);
  });

  test(`${kind}: missing metadata uses existing defaults and ignores the retired listing file`, async (t) => {
    const f = fixture(t, kind, { id: "example", ...(kind === "git" ? { description: "Manifest description" } : {}) });
    f.record.categories = ["utils"];
    const detail = await f.detail();
    assert.equal(detail.name, "Example");
    assert.equal(detail.translations, undefined);
    assert.equal(detail.overviewTranslations, undefined);
    assert.equal(detail.icon, undefined);
    assert.deepEqual(detail.media, []);
  });

  test(`${kind}: a Themes category does not impose screenshot requirements`, async (t) => {
    const f = fixture(t, kind, { id: "example", description: "Manifest description", media: ["assets/demo.mp4"] });
    assert.deepEqual((await f.detail()).media, [`${f.base}assets/demo.mp4`]);
    assert.deepEqual(await f.validate(), []);
  });

  test(`${kind}: media references are published for review without requiring an image`, async (t) => {
    const f = fixture(t, kind, { id: "example", description: "Manifest description", media: ["https://example.test/demo.mp4", "assets/review.png"] });
    assert.deepEqual((await f.detail()).media, ["https://example.test/demo.mp4", `${f.base}assets/review.png`]);
    assert.deepEqual(await f.validate(), []);
  });

  for (const [label, manifest, pattern] of [
    ["path traversal", { media: ["../outside.png"] }, /inside|relative/],
    ["absolute path", { icon: "/icon.png", media: [] }, /inside|relative/],
    ["invalid media type", { media: "assets/icon.png" }, /array/],
    ["invalid name", { name: 42 }, /name/],
    ["unsupported format", { media: ["https://example.test/image.svg"] }, /png|image/],
  ] as const) {
    test(`${kind}: ${label} gives an author-fixable error`, async (t) => {
      const f = fixture(t, kind, { id: "example", description: "Manifest description", ...manifest });
      await assert.rejects(f.validate(), (error: Error) => error instanceof AuthorError && pattern.test(error.message));
    });
  }
}

test("npm file reads need only the artifact pin, without repository metadata or provenance", async (t) => {
  const { client, record } = fixture(t, "npm", { name: "Package name" });
  const files = await readArtifactFiles(client, record.artifact);
  assert.deepEqual(files, {
    manifest: '{"name":"Package name"}',
    overview: "A theme for focused work.",
  });
});

for (const field of ["integrity", "resolved"] as const) {
  test(`npm rejects a changed ${field} pin before returning package files`, async (t) => {
    const { client, record } = fixture(t, "npm", { name: "Package name" });
    assert.equal(record.artifact.kind, "npm");
    await assert.rejects(readArtifactFiles(client, {
      ...record.artifact, [field]: "changed",
    }), /differs from the pinned record/);
  });
}

for (const kind of ["npm", "git"] as const) {
  test(`${kind}: translated publication uses only the reviewed artifact and overrides each field`, async (t) => {
    const f = fixture(t, kind, {
      id: "example", name: "Example", description: "English description",
      translations: { "zh-CN": { name: "示例", description: "中文描述" }, fr: { name: "Exemple" } },
    }, { translations: { "zh-CN": { name: "审阅名称" }, de: { description: "Beschreibung" } } }, {
      "OVERVIEW.zh-CN.md": "中文概述", "OVERVIEW.ja.md": "日本語の概要",
    });
    const detail = await resolvePlugin(f.client, f.record, "Reviewer English", {
      "zh-CN": "Reviewer Chinese", fr: "Présentation du réviseur",
    });
    // A reader selects missing fields independently and missing overviews as a whole.
    assert.equal(detail.translations!.fr.description ?? detail.description, detail.description);
    assert.equal(detail.overviewTranslations!.de ?? detail.readme, detail.readme);
    assert.equal(detail.name, "Example");
    assert.equal(detail.description, kind === "npm" ? "Package description" : "English description");
    assert.equal(detail.readme, "A theme for focused work.");
    assert.deepEqual(detail.translations, {
      "zh-CN": { name: "审阅名称", description: "中文描述" }, fr: { name: "Exemple" }, de: { description: "Beschreibung" },
    });
    assert.deepEqual(detail.overviewTranslations, { "zh-CN": "中文概述", ja: "日本語の概要", fr: "Présentation du réviseur" });
    const summary = summarize(detail);
    assert.deepEqual(summary.translations, detail.translations);
    assert.equal("readme" in summary, false);
    assert.equal("overviewTranslations" in summary, false);
    assert.deepEqual(await f.validate(), []);
  });

  test(`${kind}: localized media resolves relative paths, merges overrides, clears with [], and requires default media`, async (t) => {
    const f = fixture(
      t,
      kind,
      {
        id: "example",
        name: "Example",
        description: "English description",
        media: ["assets/screen shot.PNG"],
        translations: {
          "zh-CN": {
            name: "示例",
            media: ["assets/demo.mp4", "assets/screen shot.PNG"],
          },
          ja: {
            name: "例",
            media: ["https://example.test/ja.png"],
          },
          fr: {
            media: ["assets/screen shot.PNG"],
          },
        },
      },
      {
        translations: {
          "zh-CN": { name: "审阅名称" },
          ja: { media: ["https://example.test/ja-override.webp"] },
          fr: { media: [] },
        },
      },
    );
    const detail = await f.detail();
    assert.deepEqual(detail.media, [`${f.base}assets/screen%20shot.PNG`]);
    assert.deepEqual(detail.translations, {
      "zh-CN": {
        name: "审阅名称",
        media: [`${f.base}assets/demo.mp4`, `${f.base}assets/screen%20shot.PNG`],
      },
      ja: {
        name: "例",
        media: ["https://example.test/ja-override.webp"],
      },
      fr: {
        media: [],
      },
    });
    assert.deepEqual(summarize(detail).translations, detail.translations);
    assert.deepEqual(await f.validate(), []);

    const clearedKeepName = fixture(
      t,
      kind,
      {
        id: "example",
        description: "Manifest description",
        media: ["assets/screen shot.PNG"],
        translations: { "zh-CN": { name: "示例", media: ["assets/demo.mp4"] } },
      },
      {
        translations: { "zh-CN": { media: [] } },
      },
    );
    const clearedDetail = await clearedKeepName.detail();
    assert.deepEqual(clearedDetail.translations, { "zh-CN": { name: "示例", media: [] } });
    assert.deepEqual(await clearedKeepName.validate(), []);

    const clearedBoth = fixture(
      t,
      kind,
      {
        id: "example",
        description: "Manifest description",
        media: ["missing.png"],
        translations: { "zh-CN": { media: ["missing-zh.png"] } },
      },
      {
        media: [],
        translations: { "zh-CN": { media: [] } },
      },
    );
    assert.deepEqual((await clearedBoth.detail()).media, []);
    assert.deepEqual((await clearedBoth.detail()).translations, { "zh-CN": { media: [] } });
    assert.deepEqual(await clearedBoth.validate(), []);
  });

  test(`${kind}: explicit empty localized media stays distinct from omitted media`, async (t) => {
    const manifestOptOut = fixture(
      t,
      kind,
      {
        id: "example",
        description: "Manifest description",
        media: ["assets/screen shot.PNG"],
        translations: {
          zh: { media: ["assets/demo.mp4"] },
          "zh-CN": { media: [] },
          ko: { name: "한국어" },
        },
      },
    );
    const manifestDetail = await manifestOptOut.detail();
    assert.deepEqual(manifestDetail.translations, {
      zh: { media: [`${manifestOptOut.base}assets/demo.mp4`] },
      "zh-CN": { media: [] },
      ko: { name: "한국어" },
    });
    assert.equal("media" in manifestDetail.translations!.ko, false);
    assert.deepEqual(summarize(manifestDetail).translations, manifestDetail.translations);
    assert.deepEqual(await manifestOptOut.validate(), []);

    const listingOptOut = fixture(
      t,
      kind,
      {
        id: "example",
        description: "Manifest description",
        media: ["assets/screen shot.PNG"],
        translations: {
          zh: { media: ["assets/demo.mp4"] },
          "zh-CN": { name: "示例", media: ["assets/demo.mp4"] },
          ja: { name: "例" },
        },
      },
      {
        translations: {
          "zh-CN": { media: [] },
        },
      },
    );
    const listingDetail = await listingOptOut.detail();
    assert.deepEqual(listingDetail.translations, {
      zh: { media: [`${listingOptOut.base}assets/demo.mp4`] },
      "zh-CN": { name: "示例", media: [] },
      ja: { name: "例" },
    });
    assert.equal("media" in listingDetail.translations!.ja, false);
    assert.deepEqual(summarize(listingDetail).translations, listingDetail.translations);
    assert.deepEqual(await listingOptOut.validate(), []);
  });

  for (const [label, manifest, listing] of [
    [
      "manifest localized media without default media",
      { id: "example", description: "Manifest description", translations: { "zh-CN": { media: ["assets/screen shot.PNG"] } } },
      undefined,
    ],
    [
      "manifest localized media with empty default media",
      { id: "example", description: "Manifest description", media: [], translations: { "zh-CN": { media: ["assets/screen shot.PNG"] } } },
      undefined,
    ],
    [
      "listing localized media without default media",
      { id: "example", description: "Manifest description" },
      { translations: { "zh-CN": { media: ["https://example.test/zh.png"] } } },
    ],
    [
      "manifest localized media when listing clears default media",
      { id: "example", description: "Manifest description", media: ["assets/screen shot.PNG"], translations: { "zh-CN": { media: ["assets/demo.mp4"] } } },
      { media: [] },
    ],
  ] as const) {
    test(`${kind}: rejects ${label}`, async (t) => {
      const f = fixture(t, kind, manifest, listing);
      await assert.rejects(f.validate(), AuthorError);
      await assert.rejects(f.detail(), AuthorError);
    });
  }

  for (const translations of [
    { "zh-cn": { name: "示例" } }, { en: { name: "Example" } }, { "not a tag": {} },
    { "zh-CN": { name: " " } }, { "zh-CN": [] }, [],
    { "zh-CN": { media: "assets/zh.png" } },
    { "zh-CN": { media: ["../outside.png"] } },
    { "zh-CN": { media: ["https://example.test/zh.svg"] } },
  ]) {
    test(`${kind}: invalid listing translations ${JSON.stringify(translations)}`, async (t) => {
      const f = fixture(t, kind, { id: "example", description: "Manifest description", translations });
      await assert.rejects(f.validate(), AuthorError);
      await assert.rejects(f.detail(), AuthorError);
    });
  }
  for (const filename of ["OVERVIEW.backup.md", "OVERVIEW.notes.md", "OVERVIEW.not a tag.md", "OVERVIEW.zh-cn.md", "OVERVIEW.en.md", "README.zh-CN.md"]) {
    test(`${kind}: auxiliary overview ${filename} is ignored`, async (t) => {
      const f = fixture(t, kind, { id: "example", description: "Manifest description" }, undefined, { [filename]: "Auxiliary content" });
      const detail = await f.detail();
      assert.equal(detail.readme, "A theme for focused work.");
      assert.equal(detail.overviewTranslations, undefined);
      assert.deepEqual(await f.validate(), []);
    });
  }

  test(`${kind}: overview discovery loads canonical 2/3-letter language codes`, async (t) => {
    const f = fixture(t, kind, { id: "example", description: "Manifest description" }, undefined, {
      "OVERVIEW.zh-CN.md": "中文概述", "OVERVIEW.fr.md": "Présentation",
      "OVERVIEW.ast.md": "Resume n'asturianu",
    });
    const detail = await f.detail();
    assert.equal(detail.readme, "A theme for focused work.");
    assert.deepEqual(detail.overviewTranslations, {
      "zh-CN": "中文概述", fr: "Présentation", ast: "Resume n'asturianu",
    });
    assert.equal(detail.translations, undefined);
    assert.deepEqual(await f.validate(), []);
  });
}

for (const kind of ["npm", "git"] as const) {
  for (const filename of ["OVERVIEW.md", "OVERVIEW.zh-CN.md", "OVERVIEW.fr.md"]) {
    test(`${kind}: ${filename} uses the same file boundary checks`, async (t) => {
      const f = fixture(t, kind, { id: "example", description: "Manifest description" }, undefined, {}, [filename]);
      await assert.rejects(f.validate(), /regular file|escapes plugin directory/);
      await assert.rejects(f.detail(), /regular file|escapes plugin directory/);
    });
  }

  test(`${kind}: funding waterfall resolves listing > manifest > package.json > GitHub fundingLinks`, async (t) => {
    const githubFallback = [{ url: "https://github.com/sponsors/repo-owner", platform: "github" }];

    // 4. GitHub fallback when nothing higher is declared.
    const fromGitHub = fixture(t, kind, { id: "example", description: "Manifest description" });
    assert.deepEqual((await fromGitHub.detail(githubFallback)).funding, githubFallback);

    // 3. package.json funding works for both npm AND git plugins and beats GitHub.
    const fromPackage = fixture(
      t,
      kind,
      { id: "example", description: "Manifest description" },
      undefined,
      {},
      [],
      { funding: { type: "individual", url: "https://ko-fi.com/alice" } },
    );
    assert.deepEqual((await fromPackage.detail(githubFallback)).funding, [
      { url: "https://ko-fi.com/alice", platform: "kofi" },
    ]);

    // 2. Manifest funding beats package.json and GitHub, and explicit [] opts out.
    const fromManifest = fixture(
      t,
      kind,
      { id: "example", description: "Manifest description", funding: [{ url: "https://buymeacoffee.com/alice" }] },
      undefined,
      {},
      [],
      { funding: "https://ko-fi.com/alice" },
    );
    assert.deepEqual((await fromManifest.detail(githubFallback)).funding, [
      { url: "https://buymeacoffee.com/alice", platform: "buymeacoffee" },
    ]);

    const manifestOptOut = fixture(
      t,
      kind,
      { id: "example", description: "Manifest description", funding: [] },
      undefined,
      {},
      [],
      { funding: "https://ko-fi.com/alice" },
    );
    assert.equal((await manifestOptOut.detail(githubFallback)).funding, undefined);

    // 1. Registry listing override beats everything, and explicit [] opts out.
    const fromListing = fixture(
      t,
      kind,
      { id: "example", description: "Manifest description", funding: [{ url: "https://buymeacoffee.com/alice" }] },
      { funding: [{ url: "https://polar.sh/alice", label: "Back on Polar" }] },
    );
    assert.deepEqual((await fromListing.detail(githubFallback)).funding, [
      { url: "https://polar.sh/alice", platform: "polar", label: "Back on Polar" },
    ]);

    const listingOptOut = fixture(
      t,
      kind,
      { id: "example", description: "Manifest description", funding: [{ url: "https://buymeacoffee.com/alice" }] },
      { funding: [] },
    );
    assert.equal((await listingOptOut.detail(githubFallback)).funding, undefined);
  });
}

test("git: malformed package.json falls through cleanly to GitHub fundingLinks", async (t) => {
  const f = fixture(t, "git", { id: "example", description: "Manifest description" }, undefined, {}, [], "{ not valid json");
  const githubFallback = [{ url: "https://ifdian.net/a/xrsec" }];
  assert.deepEqual((await f.detail(githubFallback)).funding, githubFallback);
  assert.deepEqual(await f.validate(), []);
});

for (const kind of ["npm", "git"] as const) {
  test(`${kind}: manifest requirements.app is accepted, validated, and preserved in published metadata`, async (t) => {
    const f = fixture(t, kind, {
      id: "example",
      description: "Manifest description",
      requirements: { paseo: " >=0.18.0 ", app: " >=0.19.2 " },
    });
    const detail = await f.detail();
    assert.deepEqual(detail.requirements, { paseo: ">=0.18.0", app: ">=0.19.2" });
    assert.deepEqual(summarize(detail).requirements, { paseo: ">=0.18.0", app: ">=0.19.2" });
    assert.deepEqual(await f.validate(), []);

    const appOnly = fixture(t, kind, {
      id: "example",
      description: "Manifest description",
      requirements: { app: ">=0.19.2" },
    });
    assert.deepEqual((await appOnly.detail()).requirements, { app: ">=0.19.2" });
    assert.deepEqual(await appOnly.validate(), []);

    const overridden = fixture(
      t,
      kind,
      { id: "example", description: "Manifest description", requirements: { paseo: ">=0.18.0", app: ">=0.19.2" } },
      { requirements: { app: ">=0.20.0" } },
    );
    assert.deepEqual((await overridden.detail()).requirements, { paseo: ">=0.18.0", app: ">=0.20.0" });

    for (const badApp of ["", "   ", 42]) {
      const invalid = fixture(t, kind, {
        id: "example",
        description: "Manifest description",
        requirements: { paseo: ">=0.18.0", app: badApp },
      });
      await assert.rejects(
        invalid.validate(),
        (error: Error) => error instanceof AuthorError && /requirements\.app must be a non-empty string/.test(error.message),
      );
      await assert.rejects(
        invalid.detail(),
        (error: Error) => error instanceof AuthorError && /requirements\.app must be a non-empty string/.test(error.message),
      );
    }
  });

  test(`${kind}: external manifest ignores unknown future keys in requirements, links, funding, and translations with warnings`, async (t) => {
    const f = fixture(t, kind, {
      id: "example",
      name: "Example",
      description: "English description",
      requirements: { paseo: ">=0.18.0", app: ">=0.19.2", futureRuntime: ">=1.0.0" },
      links: [{ label: "Docs", url: "https://example.com/docs", icon: "book", badge: "new" }],
      funding: [{ url: "https://ko-fi.com/alice", platform: "kofi", tier: "gold" }],
      translations: {
        "zh-CN": { name: "示例", subtitle: "未来字段" },
        fr: { futureOnly: "ignored" },
      },
    });

    const detailWarnings: string[] = [];
    const detail = await f.detail(undefined, (message) => detailWarnings.push(message));
    assert.deepEqual(detail.requirements, { paseo: ">=0.18.0", app: ">=0.19.2" });
    assert.deepEqual(detail.links, [{ label: "Docs", url: "https://example.com/docs", icon: "book" }]);
    assert.deepEqual(detail.funding, [{ url: "https://ko-fi.com/alice", platform: "kofi" }]);
    assert.deepEqual(detail.translations, { "zh-CN": { name: "示例" } });

    const validateWarnings: string[] = [];
    assert.deepEqual(await f.validate((message) => validateWarnings.push(message)), []);

    for (const warnings of [detailWarnings, validateWarnings]) {
      assert.equal(warnings.length, 5);
      for (const expectedField of [
        "requirements.futureRuntime",
        "links[0].badge",
        "funding[0].tier",
        "translations.zh-CN.subtitle",
        "translations.fr.futureOnly",
      ]) {
        assert.ok(
          warnings.some((warning) => warning.includes("acme/example") && warning.includes(expectedField)),
          `expected warning for ${expectedField}, got: ${JSON.stringify(warnings)}`,
        );
      }
    }

    const unknownOnlyRequirements = fixture(t, kind, {
      id: "example",
      description: "Manifest description",
      requirements: { futureRuntime: ">=1.0.0" },
      translations: { fr: { futureOnly: "ignored" } },
    });
    const unknownOnlyWarnings: string[] = [];
    const unknownOnlyDetail = await unknownOnlyRequirements.detail(undefined, (w) => unknownOnlyWarnings.push(w));
    assert.equal(unknownOnlyDetail.requirements, undefined);
    assert.equal(unknownOnlyDetail.translations, undefined);
    assert.equal(unknownOnlyWarnings.length, 2);
  });

  test(`${kind}: requires valid manifest.id matching PluginIdSchema`, async (t) => {
    for (const badId of [undefined, "", "Example", "1bad", "acme/example", "bad_id", 42]) {
      const f = fixture(t, kind, {
        ...(badId !== undefined ? { id: badId } : {}),
        description: "Manifest description",
      });
      await assert.rejects(
        f.validate(),
        (error: Error) => error instanceof AuthorError && /id/i.test(error.message),
      );
      await assert.rejects(
        f.detail(),
        (error: Error) => error instanceof AuthorError && /id/i.test(error.message),
      );
    }
  });

  test(`${kind}: validates manifest.build argv matrix when present`, async (t) => {
    const validBuild = fixture(t, kind, {
      id: "example",
      description: "Manifest description",
      build: [["npm", "run", "build"], ["node", "scripts/copy.mjs"]],
    });
    assert.deepEqual(await validBuild.validate(), []);

    for (const badBuild of [[], [[]], ["npm run build"], [[""]], [["   "]], [[42]], "npm run build", {}]) {
      const invalidBuild = fixture(t, kind, {
        id: "example",
        description: "Manifest description",
        build: badBuild,
      });
      await assert.rejects(
        invalidBuild.validate(),
        (error: Error) => error instanceof AuthorError && /build/i.test(error.message),
      );
    }
  });

  test(`${kind}: validates semver range syntax on manifest requirements`, async (t) => {
    for (const badRange of ["latest", ">=abc", "workspace:*", "||", ">=0.18.0 ||", "1.2.3.4"]) {
      const invalidReq = fixture(t, kind, {
        id: "example",
        description: "Manifest description",
        requirements: { paseo: badRange },
      });
      await assert.rejects(
        invalidReq.validate(),
        (error: Error) => error instanceof AuthorError && /requirements\.paseo.*semver/i.test(error.message),
      );
    }
  });

  test(`${kind}: listing.media override ignores invalid manifest.media`, async (t) => {
    const f = fixture(
      t,
      kind,
      {
        id: "example",
        description: "Manifest description",
        media: ["https://example.test/invalid.svg"],
        translations: { "zh-CN": { media: ["../outside.png"] } },
      },
      {
        media: ["https://example.test/override.png"],
        translations: { "zh-CN": { media: [] } },
      },
    );
    assert.deepEqual(await f.validate(), []);
    const detail = await f.detail();
    assert.deepEqual(detail.media, ["https://example.test/override.png"]);
    assert.deepEqual(detail.translations, { "zh-CN": { media: [] } });
  });
}

test("git: requires non-empty trimmed manifest.description unless listing.description overrides it", async (t) => {
  const trimmed = fixture(t, "git", { id: "example", description: "  Trimmed git description  " });
  assert.equal((await trimmed.detail()).description, "Trimmed git description");
  assert.deepEqual(await trimmed.validate(), []);

  for (const badDesc of [undefined, "", "   ", 42]) {
    const missing = fixture(t, "git", {
      id: "example",
      ...(badDesc !== undefined ? { description: badDesc } : {}),
    });
    await assert.rejects(
      missing.validate(),
      (error: Error) => error instanceof AuthorError && /description/i.test(error.message),
    );
    await assert.rejects(
      missing.detail(),
      (error: Error) => error instanceof AuthorError && /description/i.test(error.message),
    );
  }

  const overridden = fixture(
    t,
    "git",
    { id: "example" },
    { description: "Legacy registry description override" },
  );
  assert.equal((await overridden.detail()).description, "Legacy registry description override");
  assert.deepEqual(await overridden.validate(), []);
});

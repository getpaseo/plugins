import assert from "node:assert/strict";
import { test } from "node:test";
import {
  normalizeFundingLinks,
  normalizeFundingPlatform,
  parseGitHubFundingLinks,
  parsePackageFunding,
  resolveFundingWaterfall,
} from "./funding.ts";

test("normalizeFundingPlatform normalizes aliases and infers recognized platforms from URLs", () => {
  assert.equal(normalizeFundingPlatform("GITHUB", "https://github.com/sponsors/acme"), "github");
  assert.equal(normalizeFundingPlatform("github-sponsors", "https://example.com"), "github");
  assert.equal(normalizeFundingPlatform("KO_FI", "https://ko-fi.com/alice"), "kofi");
  assert.equal(normalizeFundingPlatform("ko-fi", "https://ko-fi.com/alice"), "kofi");
  assert.equal(normalizeFundingPlatform("BUY_ME_A_COFFEE", "https://buymeacoffee.com/alice"), "buymeacoffee");
  assert.equal(normalizeFundingPlatform("bmc", "https://buymeacoff.ee/alice"), "buymeacoffee");
  assert.equal(normalizeFundingPlatform("OPEN_COLLECTIVE", "https://opencollective.com/acme"), "opencollective");
  assert.equal(normalizeFundingPlatform("PATREON", "https://www.patreon.com/alice"), "patreon");
  assert.equal(normalizeFundingPlatform("POLAR", "https://polar.sh/alice"), "polar");
  assert.equal(normalizeFundingPlatform("LIBERAPAY", "https://liberapay.com/alice"), "liberapay");
  assert.equal(normalizeFundingPlatform("PAYPAL", "https://paypal.me/alice"), "paypal");

  // Generic labels fall back to URL inference.
  assert.equal(normalizeFundingPlatform("CUSTOM", "https://www.paypal.com/paypalme/alice"), "paypal");
  assert.equal(normalizeFundingPlatform("CUSTOM", "https://paypal.me/alice"), "paypal");
  assert.equal(normalizeFundingPlatform("individual", "https://github.com/sponsors/alice"), "github");
  assert.equal(normalizeFundingPlatform(undefined, "https://ko-fi.com/alice"), "kofi");
  assert.equal(normalizeFundingPlatform(undefined, "https://buymeacoff.ee/alice"), "buymeacoffee");
  assert.equal(normalizeFundingPlatform(undefined, "https://opencollective.com/acme"), "opencollective");
  assert.equal(normalizeFundingPlatform(undefined, "https://patreon.com/alice"), "patreon");
  assert.equal(normalizeFundingPlatform(undefined, "https://polar.sh/alice"), "polar");
  assert.equal(normalizeFundingPlatform(undefined, "https://liberapay.com/alice"), "liberapay");

  // Generic/custom URLs like Afdian leave platform undefined when platform is generic or absent.
  assert.equal(normalizeFundingPlatform("CUSTOM", "https://ifdian.net/a/xrsec"), undefined);
  assert.equal(normalizeFundingPlatform("individual", "https://afdian.com/a/alice"), undefined);
  assert.equal(normalizeFundingPlatform(undefined, "https://example.com/sponsor"), undefined);
});

test("parseGitHubFundingLinks rewrites GitHub profile URLs to Sponsors URLs and normalizes platforms", () => {
  const links = parseGitHubFundingLinks([
    { platform: "GITHUB", url: "https://github.com/stevecastaneda" },
    { platform: "GITHUB", url: "https://github.com/sponsors/already-sponsors" },
    { platform: "KO_FI", url: "https://ko-fi.com/ChrisLauinger77" },
    { platform: "CUSTOM", url: "https://www.paypal.com/paypalme/chrislauinger" },
    { platform: "BUY_ME_A_COFFEE", url: "https://buymeacoffee.com/christianlz" },
    { platform: "CUSTOM", url: "https://ifdian.net/a/xrsec" },
    { platform: "CUSTOM", url: "http://insecure.example.com/donate" },
  ]);

  assert.deepEqual(links, [
    { url: "https://github.com/sponsors/stevecastaneda", platform: "github" },
    { url: "https://github.com/sponsors/already-sponsors", platform: "github" },
    { url: "https://ko-fi.com/ChrisLauinger77", platform: "kofi" },
    { url: "https://www.paypal.com/paypalme/chrislauinger", platform: "paypal" },
    { url: "https://buymeacoffee.com/christianlz", platform: "buymeacoffee" },
    { url: "https://ifdian.net/a/xrsec" },
  ]);
});

test("parsePackageFunding supports npm string, object, and array forms and drops insecure URLs", () => {
  assert.deepEqual(parsePackageFunding("https://ko-fi.com/alice"), [
    { url: "https://ko-fi.com/alice", platform: "kofi" },
  ]);
  assert.deepEqual(
    parsePackageFunding({ type: "individual", url: "https://github.com/sponsors/alice" }),
    [{ url: "https://github.com/sponsors/alice", platform: "github" }],
  );
  assert.deepEqual(
    parsePackageFunding([
      "http://insecure.example.com",
      { type: "patreon", url: "https://www.patreon.com/alice" },
      "https://polar.sh/alice",
    ]),
    [
      { url: "https://www.patreon.com/alice", platform: "patreon" },
      { url: "https://polar.sh/alice", platform: "polar" },
    ],
  );
});

test("normalizeFundingLinks deduplicates canonical URLs while keeping first-seen order and label", () => {
  const links = normalizeFundingLinks([
    { url: "https://github.com/sponsors/Alice/", platform: "GITHUB", label: "Sponsor Alice" },
    { url: "https://www.github.com/sponsors/alice", platform: "github" },
    { url: "https://www.paypal.com/paypalme/alice/", platform: "custom" },
    { url: "https://paypal.com/paypalme/Alice", platform: "paypal" },
    { url: "https://ifdian.net/a/CaseSensitive" },
    { url: "https://ifdian.net/a/casesensitive" },
  ]);

  assert.deepEqual(links, [
    { url: "https://github.com/sponsors/Alice/", platform: "github", label: "Sponsor Alice" },
    { url: "https://www.paypal.com/paypalme/alice/", platform: "paypal" },
    { url: "https://ifdian.net/a/CaseSensitive" },
    { url: "https://ifdian.net/a/casesensitive" },
  ]);
});

test("resolveFundingWaterfall applies strict precedence and explicit empty opt-outs", () => {
  const listing = [{ url: "https://polar.sh/override" }];
  const manifest = [{ url: "https://ko-fi.com/manifest" }];
  const pkg = [{ url: "https://buymeacoffee.com/pkg" }];
  const github = [{ url: "https://github.com/sponsors/repo", platform: "github" }];

  // 1. Registry override wins over everything.
  assert.deepEqual(resolveFundingWaterfall({ listing, manifest, package: pkg, github }), [
    { url: "https://polar.sh/override", platform: "polar" },
  ]);

  // Explicit empty registry override suppresses all lower tiers.
  assert.equal(resolveFundingWaterfall({ listing: [], manifest, package: pkg, github }), undefined);

  // 2. Manifest wins over package.json and GitHub.
  assert.deepEqual(resolveFundingWaterfall({ manifest, package: pkg, github }), [
    { url: "https://ko-fi.com/manifest", platform: "kofi" },
  ]);

  // Explicit empty manifest funding suppresses package.json and GitHub.
  assert.equal(resolveFundingWaterfall({ manifest: [], package: pkg, github }), undefined);

  // 3. package.json wins over GitHub.
  assert.deepEqual(resolveFundingWaterfall({ package: pkg, github }), [
    { url: "https://buymeacoffee.com/pkg", platform: "buymeacoffee" },
  ]);

  // Empty package.json funding falls through to GitHub.
  assert.deepEqual(resolveFundingWaterfall({ package: [], github }), [
    { url: "https://github.com/sponsors/repo", platform: "github" },
  ]);

  // 4. GitHub wins when higher tiers are absent.
  assert.deepEqual(resolveFundingWaterfall({ github }), [
    { url: "https://github.com/sponsors/repo", platform: "github" },
  ]);

  // Absent everywhere returns undefined.
  assert.equal(resolveFundingWaterfall({}), undefined);
});

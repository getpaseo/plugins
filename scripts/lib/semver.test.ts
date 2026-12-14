import assert from "node:assert/strict";
import { test } from "node:test";
import { compareSemver } from "./semver.ts";

test("compareSemver orders core versions numerically", () => {
  assert.equal(compareSemver("1.0.0", "1.0.0"), 0);
  assert.equal(compareSemver("1.0.0", "1.0.1"), -1);
  assert.equal(compareSemver("1.10.0", "1.2.0"), 1);
  assert.equal(compareSemver("2.0.0", "1.99.99"), 1);
});

test("compareSemver orders prerelease precedence and ignores build metadata", () => {
  const ordered = [
    "1.0.0-alpha",
    "1.0.0-alpha.1",
    "1.0.0-alpha.beta",
    "1.0.0-beta",
    "1.0.0-beta.2",
    "1.0.0-beta.11",
    "1.0.0-rc.1",
    "1.0.0",
  ];
  for (let i = 0; i < ordered.length; i += 1) {
    for (let j = 0; j < ordered.length; j += 1) {
      assert.equal(
        Math.sign(compareSemver(ordered[i], ordered[j])!),
        Math.sign(i - j),
        `${ordered[i]} vs ${ordered[j]}`,
      );
    }
  }
  assert.equal(compareSemver("1.0.0-1", "1.0.0-alpha"), -1);
  assert.equal(compareSemver("1.0.0+build.1", "1.0.0+build.2"), 0);
});

test("compareSemver returns null for non-exact versions", () => {
  assert.equal(compareSemver("v1.0.0", "1.0.0"), null);
  assert.equal(compareSemver("1.0", "1.0.0"), null);
  assert.equal(compareSemver("latest", "1.0.0"), null);
});

import test from "ava";
import { resolveVersion } from "../src/download.js";

function mustNotBeCalled() {
  throw new Error("GitHub must not be called");
}

const noGitHub = {
  paginate: async () => mustNotBeCalled(),
  rest: {
    repos: {
      getLatestRelease: async () => mustNotBeCalled(),
      listReleases: () => mustNotBeCalled()
    }
  }
};

function invalidVersionMessage(input) {
  return `invalid version ${JSON.stringify(input)}: use "latest", a major ("2"), a major.minor ("2.11") or a full version ("2.11.43")`;
}

const rejected = [
  ["LATEST", "upper-case alias"],
  ["V2.11.43", "upper-case V prefix"],
  ["", "empty"],
  [" ", "whitespace only"],
  ["2.11.43 ", "trailing space"],
  ["2.11.43\n", "trailing newline"],
  ["../../x", "dot segments"],
  ["a/../../b", "slashes and dot segments"],
  ["2.11.43/../../x", "valid prefix then extra path"],
  ["../2.11.43", "extra path then valid version"],
  ["2.0.0-rc1/x", "slash inside a pre-release"],
  ["%2e%2e%2f", "percent-encoded characters"],
  ["x/%2e%2e/y", "percent-encoded dot segment"],
  ["..\\..\\x", "backslashes"],
  ["2.11.43+build", "build metadata"],
  ["2.11.43-", "empty pre-release"],
  ["2.0.0-rc..1", "empty pre-release identifier"],
  ["nightly", "non-version tag"]
];

for (const [input, description] of rejected) {
  test(`resolveVersion rejects ${description} (${JSON.stringify(input)}) without calling GitHub`, async t => {
    await t.throwsAsync(resolveVersion(input, "", noGitHub), { message: invalidVersionMessage(input) });
  });
}

test("resolveVersion accepts a pre-release full version as-is without calling GitHub", async t => {
  t.is(await resolveVersion("2.0.0-rc1", "", noGitHub), "2.0.0-rc1");
});

test("resolveVersion strips a leading v from a pre-release full version", async t => {
  t.is(await resolveVersion("v2.0.0-rc1", "", noGitHub), "2.0.0-rc1");
});

function latestReleaseOctokit(tagName) {
  return {
    paginate: async () => mustNotBeCalled(),
    rest: {
      repos: {
        getLatestRelease: async () => ({ data: { tag_name: tagName } }),
        listReleases: () => mustNotBeCalled()
      }
    }
  };
}

const rejectedLatestTags = [
  ["2.67.0/x", "a tag with a slash"],
  ["../x", "a tag with dot segments"],
  ["../2.67.0", "extra path then a stable version"],
  ["nightly", "a non-version tag"],
  ["v2.67.0-rc1", "a pre-release tag"]
];

for (const [tag, description] of rejectedLatestTags) {
  test(`resolveVersion latest rejects ${description}`, async t => {
    await t.throwsAsync(resolveVersion("latest", "", latestReleaseOctokit(tag)), {
      message: `newest Kosli CLI release has an unexpected tag ${JSON.stringify(tag)}: pin a version ("2.11.43") instead of "latest"`
    });
  });
}

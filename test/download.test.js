import test from "ava";
import {
  getAssetFilename,
  getChecksumsUrl,
  getDownloadUrl,
  isZipAsset,
  resolveVersion,
  verifyChecksum
} from "../src/download.js";
import { withRetries } from "../src/retry.js";

const baseUrl = "https://github.com/kosli-dev/cli/releases/download/";
const testCases = [
  { version: "0.1.15", platform: "darwin", arch: "amd64", expected: "v0.1.15/kosli_0.1.15_darwin_amd64.tar.gz" },
  { version: "0.1.15", platform: "darwin", arch: "arm64", expected: "v0.1.15/kosli_0.1.15_darwin_arm64.tar.gz" },
  { version: "0.1.15", platform: "linux", arch: "amd64", expected: "v0.1.15/kosli_0.1.15_linux_amd64.tar.gz" },
  { version: "0.1.15", platform: "linux", arch: "x64", expected: "v0.1.15/kosli_0.1.15_linux_amd64.tar.gz" },
  { version: "0.1.15", platform: "linux", arch: "arm64", expected: "v0.1.15/kosli_0.1.15_linux_arm64.tar.gz" },
  { version: "0.1.15", platform: "win32", arch: "amd64", expected: "v0.1.15/kosli_0.1.15_windows_amd64.zip" },
  { version: "0.1.15", platform: "win32", arch: "arm64", expected: "v0.1.15/kosli_0.1.15_windows_arm64.zip" }
];
//https://github.com/kosli-dev/cli/releases/download/v0.1.15/kosli_0.1.15_linux_x64.tar.gz
testCases.forEach(element => {
  const { version, platform, arch, expected } = element;
  test(`version: ${version} platform: ${platform} arch: ${arch} should render ${expected}`, t => {
    const res = getDownloadUrl({ version, platform, arch });
    t.is(res, baseUrl + expected);
  });
});

function fakeOctokit(response) {
  return {
    rest: {
      repos: {
        getLatestRelease: async ({ owner, repo }) => {
          if (typeof response === "function") {
            return response({ owner, repo });
          }
          return response;
        }
      }
    }
  };
}

test("resolveVersion passes through a concrete semver unchanged", async t => {
  const result = await resolveVersion("2.11.43", "token-unused");
  t.is(result, "2.11.43");
});

test("resolveVersion with 'latest' strips the leading v from the release tag", async t => {
  const octokit = fakeOctokit({ data: { tag_name: "v2.12.0" } });
  const result = await resolveVersion("latest", "", octokit);
  t.is(result, "2.12.0");
});

test("resolveVersion with 'latest' returns the tag unchanged if there is no leading v", async t => {
  const octokit = fakeOctokit({ data: { tag_name: "2.12.0" } });
  const result = await resolveVersion("latest", "", octokit);
  t.is(result, "2.12.0");
});

test("resolveVersion with 'latest' requests the kosli-dev/cli repo", async t => {
  let captured;
  const octokit = fakeOctokit(args => {
    captured = args;
    return { data: { tag_name: "v9.9.9" } };
  });
  await resolveVersion("latest", "", octokit);
  t.deepEqual(captured, { owner: "kosli-dev", repo: "cli" });
});

test("resolveVersion surfaces a descriptive error when the API call fails", async t => {
  const octokit = {
    rest: {
      repos: {
        getLatestRelease: async () => {
          throw new Error("HTTP 403 rate limit exceeded");
        }
      }
    }
  };
  await t.throwsAsync(resolveVersion("latest", "", octokit), {
    message: /failed to resolve latest Kosli CLI version.*rate limit/
  });
});

test("resolveVersion rejects 'Latest' (mixed case): it is not the alias and not a version", async t => {
  await t.throwsAsync(resolveVersion("Latest", "token-unused"), {
    message: 'invalid version "Latest": use "latest", a major ("2"), a major.minor ("2.11") or a full version ("2.11.43")'
  });
});

// --- major / minor version pinning ---

function fakeReleasesOctokit(releases) {
  return {
    // Real octokit.paginate(endpoint, params) walks every page; the fake just
    // returns the canned list regardless of the endpoint passed in.
    paginate: async () => releases,
    rest: {
      repos: {
        listReleases: () => ({ data: releases })
      }
    }
  };
}

const releaseFixture = [
  { tag_name: "v10.0.0", draft: false, prerelease: false },
  { tag_name: "v3.0.0", draft: false, prerelease: false },
  { tag_name: "v2.28.0-rc.1", draft: false, prerelease: true },
  { tag_name: "v2.30.0", draft: true, prerelease: false },
  { tag_name: "v2.27.0", draft: false, prerelease: false },
  { tag_name: "v2.27.3", draft: false, prerelease: false },
  { tag_name: "v2.26.5", draft: false, prerelease: false },
  { tag_name: "v2.9.0", draft: false, prerelease: false },
  { tag_name: "v1.40.0", draft: false, prerelease: false },
  { tag_name: "nightly", draft: false, prerelease: false }
];

test("resolveVersion resolves a bare major to the newest stable release in that major", async t => {
  const result = await resolveVersion("2", "", fakeReleasesOctokit(releaseFixture));
  t.is(result, "2.27.3");
});

test("resolveVersion accepts a leading v on a major pin", async t => {
  const result = await resolveVersion("v2", "", fakeReleasesOctokit(releaseFixture));
  t.is(result, "2.27.3");
});

test("resolveVersion never resolves a major pin to a higher major", async t => {
  // The fixture has higher majors (v3.0.0 and v10.0.0); a "2" pin must stay on
  // major 2, never the highest available overall.
  const result = await resolveVersion("2", "", fakeReleasesOctokit(releaseFixture));
  t.is(result.split(".")[0], "2");
});

test("resolveVersion excludes pre-releases and drafts from a major pin", async t => {
  // 2.28.0-rc.1 (prerelease) and 2.30.0 (draft) must be ignored, so 2.27.3 wins.
  const result = await resolveVersion("2", "", fakeReleasesOctokit(releaseFixture));
  t.is(result, "2.27.3");
});

test("resolveVersion orders a major pin numerically, not lexically", async t => {
  // A lexical sort would rank "2.9.0" above "2.27.3"; numeric ordering must not.
  const octokit = fakeReleasesOctokit([
    { tag_name: "v2.9.0", draft: false, prerelease: false },
    { tag_name: "v2.27.3", draft: false, prerelease: false }
  ]);
  t.is(await resolveVersion("2", "", octokit), "2.27.3");
});

test("resolveVersion resolves a major.minor pin to the newest patch in that line", async t => {
  const result = await resolveVersion("2.27", "", fakeReleasesOctokit(releaseFixture));
  t.is(result, "2.27.3");
});

test("resolveVersion resolves a major.minor pin independently of other minors", async t => {
  const result = await resolveVersion("2.26", "", fakeReleasesOctokit(releaseFixture));
  t.is(result, "2.26.5");
});

test("resolveVersion throws a clear error when no stable release matches a partial", async t => {
  await t.throwsAsync(resolveVersion("4", "", fakeReleasesOctokit(releaseFixture)), {
    message: /no stable kosli-dev\/cli release found matching version "4".*4\.x/
  });
});

test("resolveVersion surfaces a descriptive error when listing releases fails", async t => {
  const octokit = {
    paginate: async () => {
      throw new Error("HTTP 403 rate limit exceeded");
    },
    rest: { repos: { listReleases: () => ({ data: [] }) } }
  };
  await t.throwsAsync(resolveVersion("2", "", octokit), {
    message: /failed to resolve Kosli CLI version "2".*rate limit/
  });
});

test("resolveVersion preserves error cause so withRetries retries transient 'latest' failures", async t => {
  let calls = 0;
  const octokit = {
    rest: {
      repos: {
        getLatestRelease: async () => {
          calls++;
          if (calls < 2) {
            const err = new Error("Bad Gateway");
            err.status = 502;
            throw err;
          }
          return { data: { tag_name: "v2.12.0" } };
        }
      }
    }
  };
  const version = await withRetries(
    () => resolveVersion("latest", "", octokit),
    { sleeper: () => Promise.resolve(), random: () => 0 }
  );
  t.is(version, "2.12.0");
  t.is(calls, 2);
});

test("resolveVersion preserves error cause so withRetries retries transient partial-version failures", async t => {
  let calls = 0;
  const octokit = {
    paginate: async () => {
      calls++;
      if (calls < 2) {
        const err = new Error("Service Unavailable");
        err.status = 503;
        throw err;
      }
      return releaseFixture;
    },
    rest: { repos: { listReleases: () => ({ data: [] }) } }
  };
  const version = await withRetries(
    () => resolveVersion("2", "", octokit),
    { sleeper: () => Promise.resolve(), random: () => 0 }
  );
  t.is(version, "2.27.3");
  t.is(calls, 2);
});

test("resolveVersion does not trigger retries on non-transient Octokit errors", async t => {
  let calls = 0;
  const octokit = {
    rest: {
      repos: {
        getLatestRelease: async () => {
          calls++;
          const err = new Error("Not Found");
          err.status = 404;
          throw err;
        }
      }
    }
  };
  const err = await t.throwsAsync(
    withRetries(() => resolveVersion("latest", "", octokit), { sleeper: () => Promise.resolve() })
  );
  t.is(calls, 1);
  t.is(err.cause.status, 404);
});

// --- leading "v" on an exact pin ---

test("resolveVersion strips a leading v from an exact semver pin", async t => {
  // No octokit/token needed: an exact pin must not hit the API.
  t.is(await resolveVersion("v2.11.43", "token-unused"), "2.11.43");
});

test("resolveVersion leaves an unprefixed exact semver unchanged", async t => {
  t.is(await resolveVersion("2.11.43", "token-unused"), "2.11.43");
});

// --- asset filename / checksums url ---

test("getAssetFilename renders the tar.gz asset name on linux", t => {
  t.is(getAssetFilename({ version: "2.11.43", platform: "linux", arch: "x64" }), "kosli_2.11.43_linux_amd64.tar.gz");
});

test("getAssetFilename renders the zip asset name on windows", t => {
  t.is(getAssetFilename({ version: "2.11.43", platform: "win32", arch: "amd64" }), "kosli_2.11.43_windows_amd64.zip");
});

test("isZipAsset is true for the Windows assets", t => {
  for (const arch of ["x64", "arm64"]) {
    t.true(isZipAsset(getAssetFilename({ version: "2.11.43", platform: "win32", arch })));
  }
});

test("isZipAsset is false for the linux and darwin assets", t => {
  for (const platform of ["linux", "darwin"]) {
    for (const arch of ["x64", "arm64"]) {
      t.false(isZipAsset(getAssetFilename({ version: "2.11.43", platform, arch })));
    }
  }
});

test("getAssetFilename renders the darwin arm64 asset name", t => {
  t.is(getAssetFilename({ version: "2.11.43", platform: "darwin", arch: "arm64" }), "kosli_2.11.43_darwin_arm64.tar.gz");
});

test("getChecksumsUrl points at the release's checksums file", t => {
  t.is(
    getChecksumsUrl("2.11.43"),
    "https://github.com/kosli-dev/cli/releases/download/v2.11.43/kosli_2.11.43_checksums.txt"
  );
});

// --- verifyChecksum ---

const checksumsFixture = [
  "aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111  kosli_2.11.43_linux_amd64.tar.gz",
  "bbbb2222bbbb2222bbbb2222bbbb2222bbbb2222bbbb2222bbbb2222bbbb2222  kosli_2.11.43_windows_amd64.zip",
  ""
].join("\n");

test("verifyChecksum passes when the digest matches", t => {
  t.notThrows(() =>
    verifyChecksum(
      "aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111",
      checksumsFixture,
      "kosli_2.11.43_linux_amd64.tar.gz"
    )
  );
});

test("verifyChecksum matches case-insensitively", t => {
  t.notThrows(() =>
    verifyChecksum(
      "AAAA1111AAAA1111AAAA1111AAAA1111AAAA1111AAAA1111AAAA1111AAAA1111",
      checksumsFixture,
      "kosli_2.11.43_linux_amd64.tar.gz"
    )
  );
});

test("verifyChecksum throws on a digest mismatch", t => {
  const err = t.throws(() =>
    verifyChecksum("deadbeef", checksumsFixture, "kosli_2.11.43_linux_amd64.tar.gz")
  );
  t.regex(err.message, /checksum mismatch for "kosli_2\.11\.43_linux_amd64\.tar\.gz"/);
});

test("verifyChecksum throws when the asset is not listed", t => {
  const err = t.throws(() =>
    verifyChecksum("aaaa1111", checksumsFixture, "kosli_2.11.43_linux_arm64.tar.gz")
  );
  t.regex(err.message, /does not list an entry for "kosli_2\.11\.43_linux_arm64\.tar\.gz"/);
});

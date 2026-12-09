import test from "ava";
import { GITHUB_DOWNLOAD_URL } from "../src/download.js";
import { getDownloadConfig } from "../src/mirror.js";

const mirrorUrl = "https://artifactory.example.com/artifactory/github-remote/kosli-dev/cli/releases/download";

// --- defaults ---

test("getDownloadConfig defaults to GitHub Releases without credentials", t => {
  t.deepEqual(getDownloadConfig({ version: "latest" }), {
    baseUrl: GITHUB_DOWNLOAD_URL,
    authorization: undefined,
    credential: undefined,
    requireChecksums: false
  });
});

test("getDownloadConfig requires the checksums file from a mirror", t => {
  t.true(getDownloadConfig({ downloadUrl: mirrorUrl, version: "2.11.43" }).requireChecksums);
});

test("getDownloadConfig treats empty inputs as unset", t => {
  const config = getDownloadConfig({
    downloadUrl: "",
    token: "",
    username: "",
    password: "",
    version: "2"
  });
  t.is(config.baseUrl, GITHUB_DOWNLOAD_URL);
  t.is(config.authorization, undefined);
});

test("getDownloadConfig rejects mirror credentials without download-url", t => {
  for (const creds of [{ token: "t" }, { username: "u" }, { password: "p" }]) {
    t.throws(() => getDownloadConfig({ ...creds, version: "2.11.43" }), {
      message: /require download-url/
    });
  }
});

// --- download-url ---

test("getDownloadConfig uses download-url as the base URL", t => {
  t.is(getDownloadConfig({ downloadUrl: mirrorUrl, version: "2.11.43" }).baseUrl, mirrorUrl);
});

test("getDownloadConfig strips trailing slashes from download-url", t => {
  t.is(getDownloadConfig({ downloadUrl: `${mirrorUrl}//`, version: "2.11.43" }).baseUrl, mirrorUrl);
});

test("getDownloadConfig accepts an http download-url", t => {
  const downloadUrl = "http://mirror.internal:8081/kosli";
  t.is(getDownloadConfig({ downloadUrl, version: "2.11.43" }).baseUrl, downloadUrl);
});

test("getDownloadConfig rejects credentials over an http download-url", t => {
  const downloadUrl = "http://mirror.internal:8081/kosli";
  for (const creds of [{ token: "t" }, { username: "bob", password: "pw" }]) {
    t.throws(() => getDownloadConfig({ downloadUrl, ...creds, version: "2.11.43" }), {
      message: /download-url must use https when download credentials are set/
    });
  }
});

test("getDownloadConfig rejects a download-url that is not a URL", t => {
  t.throws(() => getDownloadConfig({ downloadUrl: "artifactory/kosli", version: "2.11.43" }), {
    message: /download-url is not a valid URL/
  });
});

test("getDownloadConfig rejects a download-url with a scheme other than http or https", t => {
  t.throws(() => getDownloadConfig({ downloadUrl: "ftp://mirror.example.com/kosli", version: "2.11.43" }), {
    message: /download-url must use http or https, not ftp/
  });
});

test("getDownloadConfig rejects credentials in download-url without echoing them", t => {
  const err = t.throws(() =>
    getDownloadConfig({ downloadUrl: "https://bob:s3cret@mirror.example.com/kosli", version: "2.11.43" })
  );
  t.regex(err.message, /download-url must not contain credentials/);
  t.false(err.message.includes("s3cret"));
});

test("getDownloadConfig rejects a download-url with a query string or fragment", t => {
  for (const suffix of ["?repo=kosli", "#releases", "?", "#", "/?"]) {
    t.throws(() => getDownloadConfig({ downloadUrl: `${mirrorUrl}${suffix}`, version: "2.11.43" }), {
      message: /download-url must not contain a query string or fragment/
    });
  }
});

test("getDownloadConfig rejects an IPv6 address in download-url", t => {
  for (const downloadUrl of ["https://[::1]:8443/kosli", "https://[2001:db8::1]/kosli"]) {
    t.throws(() => getDownloadConfig({ downloadUrl, version: "2.11.43" }), {
      message: /download-url must use a hostname or IPv4 address, not an IPv6 address/
    });
  }
});

// --- version must not need the GitHub API ---

test("getDownloadConfig rejects versions that resolve through the GitHub API", t => {
  for (const version of ["latest", "2", "v2", "2.11"]) {
    t.throws(() => getDownloadConfig({ downloadUrl: mirrorUrl, version }), {
      message: new RegExp(`version "${version}" is resolved through the GitHub API`)
    });
  }
});

test("getDownloadConfig accepts versions that need no GitHub API call", t => {
  for (const version of ["2.11.43", "v2.11.43", "2.12.0-rc.1"]) {
    t.notThrows(() => getDownloadConfig({ downloadUrl: mirrorUrl, version }));
  }
});

// --- credentials ---

test("getDownloadConfig sends download-token as a Bearer token", t => {
  const config = getDownloadConfig({ downloadUrl: mirrorUrl, token: "tok3n", version: "2.11.43" });
  t.is(config.authorization, "Bearer tok3n");
  t.is(config.credential, "tok3n");
});

test("getDownloadConfig sends download-username and download-password as Basic auth", t => {
  const config = getDownloadConfig({
    downloadUrl: mirrorUrl,
    username: "bob",
    password: "pä55:word",
    version: "2.11.43"
  });
  const encoded = Buffer.from("bob:pä55:word", "utf8").toString("base64");
  t.is(config.authorization, `Basic ${encoded}`);
  t.is(config.credential, encoded);
});

test("getDownloadConfig sends no Authorization header without credentials", t => {
  const config = getDownloadConfig({ downloadUrl: mirrorUrl, version: "2.11.43" });
  t.is(config.authorization, undefined);
  t.is(config.credential, undefined);
});

test("getDownloadConfig rejects download-token together with a username or password", t => {
  for (const creds of [{ username: "bob" }, { password: "pw" }, { username: "bob", password: "pw" }]) {
    t.throws(() => getDownloadConfig({ downloadUrl: mirrorUrl, token: "t", ...creds, version: "2.11.43" }), {
      message: /set download-token or download-username and download-password, not both/
    });
  }
});

test("getDownloadConfig requires download-username and download-password together", t => {
  for (const creds of [{ username: "bob" }, { password: "pw" }]) {
    t.throws(() => getDownloadConfig({ downloadUrl: mirrorUrl, ...creds, version: "2.11.43" }), {
      message: /download-username and download-password must be set together/
    });
  }
});

test("getDownloadConfig rejects a colon in download-username", t => {
  t.throws(() => getDownloadConfig({ downloadUrl: mirrorUrl, username: "bo:b", password: "pw", version: "2.11.43" }), {
    message: /download-username must not contain ":"/
  });
});

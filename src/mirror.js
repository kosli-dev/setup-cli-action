import { GITHUB_DOWNLOAD_URL, classifyVersion } from "./download.js";

// Where to download release assets from, and the Authorization header to send.
// `credential` is the secret part of that header, for the caller to mask in logs.
// `requireChecksums` makes a missing checksums file fail the install: a mirror
// that lacks it would otherwise skip verification.
// Throws on an invalid combination of inputs. Empty inputs count as unset.
export function getDownloadConfig({ downloadUrl, token, username, password, version }) {
  if (!downloadUrl) {
    if (token || username || password) {
      throw new Error("download-token, download-username and download-password require download-url");
    }
    return {
      baseUrl: GITHUB_DOWNLOAD_URL,
      authorization: undefined,
      credential: undefined,
      requireChecksums: false
    };
  }

  const baseUrl = parseBaseUrl(downloadUrl);

  // latest and major/minor pins resolve through api.github.com, which a mirror
  // is there to avoid.
  const { kind } = classifyVersion(version);
  if (kind === "latest" || kind === "partial") {
    throw new Error(
      `version "${version}" is resolved through the GitHub API; with download-url set, pass a full version such as 2.11.43`
    );
  }

  const auth = getAuthorization({ token, username, password });
  if (auth.authorization && new URL(baseUrl).protocol === "http:") {
    throw new Error("download-url must use https when download credentials are set");
  }
  return { baseUrl, ...auth, requireChecksums: true };
}

// Errors never echo the URL, as it may carry credentials.
function parseBaseUrl(downloadUrl) {
  let parsed;
  try {
    parsed = new URL(downloadUrl);
  } catch {
    throw new Error("download-url is not a valid URL");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`download-url must use http or https, not ${parsed.protocol.slice(0, -1)}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(
      "download-url must not contain credentials; set download-token, or download-username and download-password"
    );
  }
  // URL leaves search and hash empty for a bare "?" or "#", so check the raw input.
  if (/[?#]/.test(downloadUrl)) {
    throw new Error("download-url must not contain a query string or fragment");
  }
  // @actions/http-client resolves the bracketed hostname through DNS, which fails.
  if (parsed.hostname.startsWith("[")) {
    throw new Error("download-url must use a hostname or IPv4 address, not an IPv6 address");
  }
  return downloadUrl.replace(/\/+$/, "");
}

function getAuthorization({ token, username, password }) {
  if (token && (username || password)) {
    throw new Error("set download-token or download-username and download-password, not both");
  }
  if (token) {
    return { authorization: `Bearer ${token}`, credential: token };
  }
  if (!username && !password) {
    return { authorization: undefined, credential: undefined };
  }
  if (!username || !password) {
    throw new Error("download-username and download-password must be set together");
  }
  // RFC 7617: the user-id ends at the first colon.
  if (username.includes(":")) {
    throw new Error('download-username must not contain ":"');
  }
  const credential = Buffer.from(`${username}:${password}`, "utf8").toString("base64");
  return { authorization: `Basic ${credential}`, credential };
}

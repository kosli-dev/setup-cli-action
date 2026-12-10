# setup-kosli-cli

A JavaScript GitHub Action (Node 24, ES modules) that installs the Kosli CLI from
`kosli-dev/cli` GitHub releases, or a mirror of them (`download-url`), onto Linux, macOS and
Windows runners (x64 and arm64).
Inputs and outputs live in `action.yml`; user-facing docs in `README.md`.

## Layout

- `src/index.js`: glue. Reads inputs, resolves the version, downloads, verifies, extracts, caches, adds to PATH.
  Every failure goes through the one `core.setFailed` in `setup()`.
- `src/download.js`: pure logic: asset names, URLs, version resolution, checksum verification.
- `src/retry.js`: `withRetries` with full-jitter backoff and the transient-error classifier.
- `src/mirror.js`: `getDownloadConfig` validates the `download-*` inputs and returns the base URL,
  the `Authorization` header and whether the checksums file is required.

New logic belongs in a pure module under `src/` (`download.js`, `retry.js`, `mirror.js`, or a new one for a
separate concern) as an exported function with injectable dependencies (`octokit`, `sleeper`, `random`),
leaving `index.js` as thin glue.

## Testing

- Unit tests: `npm test` (ava, `test/*.test.js`). Cover the pure functions in the `src/` modules other than `index.js`
  with fakes; nothing in them touches the network.
- Integration: `.github/workflows/test.yaml` runs the action (`uses: ./`) across OS × version
  (`2.11.27`, `"2"`, `"2.11"`, `latest`), plus a `windows-extract` job that runs with GNU tar first on PATH and
  without `pwsh`, and a `mirror` job that installs from a local HTTPS mirror requiring a token and
  asserts the exact requests it received. A change to `index.js`, extraction, platform handling or
  `download-url` is proven there, not in ava.

## Invariants

- **Version resolution** (`classifyVersion` / `resolveVersion`):
  - a full semver is used as-is with no API call;
  - `"2"` / `"2.11"` resolve to the newest *stable* release in that line, never a pre-release or a higher major;
  - the `version` output is always a bare `x.y.z`, without a leading `v`.
- **Integrity**: the downloaded asset is checked against the release's `kosli_<v>_checksums.txt`.
  A mismatch or a missing entry fails the action. A 404 on the checksums file (old releases) warns and continues,
  except with `download-url` set, where it fails: a mirror without the file would otherwise skip verification.
- **Mirror** (`download-url`): the action sends no request to github.com or api.github.com, so `latest` and
  major/minor pins are rejected. The `Authorization` header goes only to `download-url`, which must be `https`
  when credentials are set.
- **Windows**: assets are `.zip`, everything else is `.tar.gz`. `tc.extractTar` runs whichever `tar` is first
  on PATH (GNU tar can't read zips), and `Expand-Archive` (used when `pwsh` is absent) needs a `.zip`
  extension, so `extractArchive` renames the download before calling `tc.extractZip`.
- **Retries**: `withRetries` sits on top of `@actions/tool-cache`'s own retries, so its defaults are kept short.
  `ENOTFOUND` / `ECONNREFUSED` are deliberately non-transient.
- **Backwards compatibility**: users pin the rolling major tag (`@v5`). Renaming or removing an input or output,
  or changing a default, is a breaking change and needs a new major.

## Build and release

On branches, `action.yml` points at `src/index.js` and `dist/` is never committed: CI runs `npm ci && npm run build`
before `uses: ./`. `.github/workflows/release.yaml` runs on a pushed `v*.*.*` tag, commits the ncc-built `dist/` onto
that tag and, for stable tags, moves the rolling `vX` / `vX.Y` refs. The release steps are in `docs/how_to_publish.md`.

## Conventions

- Commit messages follow Conventional Commits (`fix:`, `ci:`, `fix(deps):`, …).
- Pin new or changed third-party actions in workflows to a full commit SHA with a `# vX.Y.Z` comment.
  `release.yaml` still uses tags.

# `setup-kosli-cli`

> Sets up the Kosli CLI for GitHub Actions runners

## About

This action sets up the [Kosli](https://kosli.com) [CLI](https://github.com/kosli-dev/cli), on GitHub's hosted Actions runners.

This action can be run on `ubuntu-latest`, `windows-latest`, and `macos-latest` GitHub Actions runners,
and will install and expose a specified version of the `kosli` CLI on the runner environment.

## Usage

Setup the `kosli` CLI (installs the latest release by default):

```yaml
steps:
- uses: kosli-dev/setup-cli-action@v5
```

A specific version of the `kosli` CLI can be installed:

```yaml
steps:
- name: setup-kosli-cli
  uses: kosli-dev/setup-cli-action@v5
  with:
    version: 2.11.43
```

### Pin to a major or minor version

To track a major version and pick up every update within it without ever jumping to
the next (breaking) major, pass just the major number. `version: "2"` always installs
the newest stable `2.x` release, and never `3.0.0`:

```yaml
steps:
- name: setup-kosli-cli
  uses: kosli-dev/setup-cli-action@v5
  with:
    version: "2"   # newest stable 2.x, never 3.x
```

You can pin a minor line the same way. `version: "2.11"` installs the newest stable
`2.11.z` patch:

```yaml
steps:
- name: setup-kosli-cli
  uses: kosli-dev/setup-cli-action@v5
  with:
    version: "2.11"
```

> **Quote the version.** In YAML, `version: 2.10` is parsed as the number `2.1`, which
> is not what you mean. Always quote a major or minor pin: `version: "2"`, `version: "2.10"`.

To explicitly pin to the newest published release at runtime, pass `latest`:

```yaml
steps:
- name: setup-kosli-cli
  uses: kosli-dev/setup-cli-action@v5
  with:
    version: latest
```

### Download from an internal mirror

Where runners cannot reach github.com, point `download-url` at a mirror of the
[kosli-dev/cli releases](https://github.com/kosli-dev/cli/releases), such as a JFrog Artifactory
remote repository. The mirror must serve the same paths as GitHub Releases under that base URL:
`<download-url>/v<version>/kosli_<version>_<os>_<arch>.<ext>` and
`<download-url>/v<version>/kosli_<version>_checksums.txt`.

```yaml
steps:
- name: setup-kosli-cli
  uses: kosli-dev/setup-cli-action@v5
  with:
    version: 2.11.43
    download-url: https://artifactory.example.com/artifactory/github-remote/kosli-dev/cli/releases/download
    download-username: ${{ secrets.ARTIFACTORY_USERNAME }}
    download-password: ${{ secrets.ARTIFACTORY_TOKEN }}
```

With `download-url` set, the action sends its own requests only to the mirror, never to github.com
or api.github.com. A mirror that redirects to GitHub still sends the runner there, without
credentials. The runner fetches the action itself as it does for any other action.

The action enforces these rules:

- `version` must be a full version such as `2.11.43`. The action fails for `latest` and major or
  minor pins, because those resolve through the GitHub API.
- `download-url` must be `http` or `https`, with a hostname or IPv4 address, and no credentials,
  query string or fragment.
- Credentials go to the mirror only, and need an `https` `download-url`. The action drops them if
  the mirror redirects to another host.
- The mirror must serve the checksums file. The action verifies the archive against it and fails
  if the mirror returns 404 for it.

The checksums file comes from the same mirror as the archive, so verification catches a corrupted
download, not a compromised mirror. On a self-hosted runner that keeps its tool cache between jobs,
an installed version is reused whichever source it came from.

## Inputs

The action supports the following inputs:

- `version`: The version of `kosli` to install. Accepts:
  - a full semver, e.g. `2.11.43`, installed as-is;
  - a major pin, e.g. `"2"`, which resolves to the newest stable `2.x` release;
  - a major.minor pin, e.g. `"2.11"`, which resolves to the newest stable `2.11.z` release;
  - the alias `latest`, which resolves to the newest stable release of `kosli-dev/cli`.

  Major and minor pins resolve at runtime and never select a pre-release or a higher major.
  Quote partial versions (see the note above). Defaults to `latest`.
- `github-token`: Token used to authenticate the GitHub API calls that resolve `latest` or a
  major/minor pin. Defaults to `${{ github.token }}`; normally you do not need to set this.
- `download-url`: Base URL of a mirror of the `kosli-dev/cli` GitHub Releases to download from, in
  place of `https://github.com/kosli-dev/cli/releases/download`. Requires a full `version`. See
  [Download from an internal mirror](#download-from-an-internal-mirror).
- `download-token`: Token sent to `download-url` as `Authorization: Bearer <token>`. Requires an
  `https` `download-url`.
- `download-username` and `download-password`: Credentials sent to `download-url` as Basic auth.
  Set both, or neither. Use either these or `download-token`, not both. Require an `https`
  `download-url`.

## Outputs

- `version`: The resolved `kosli` CLI version that was installed. When `version` is `latest` or a
  major/minor pin, this contains the concrete semver that was selected (e.g. `2.12.0`) and can be
  referenced by later steps via `steps.<id>.outputs.version`.

## Example job
See [Kosli CLI documentation](https://docs.kosli.com/)

```yaml
env:
  KOSLI_DRY_RUN: ${{ vars.KOSLI_DRY_RUN }}  # false
  KOSLI_API_TOKEN: ${{ secrets.KOSLI_API_TOKEN }}
  KOSLI_ORG: my-org
  KOSLI_FLOW: my-flow
  KOSLI_TRAIL: ${{ github.sha }}

jobs:
  build-image:
    runs-on: ubuntu-latest
    steps:
      - ...

      - name: Build and push Docker image to ECR
        id: build
        uses: docker/build-push-action@v5
        with:
          push: true
          ...

      - name: Setup kosli
        uses: kosli-dev/setup-cli-action@v5

      - name: Attest ECR image provenance
        run:
          kosli attest artifact "${IMAGE_NAME}" --artifact-type=oci
```

## License

[MIT](LICENSE).

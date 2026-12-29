import os from "os";
import crypto from "crypto";
import fs from "fs";
import * as core from "@actions/core";
import * as tc from "@actions/tool-cache";
import { getAssetFilename, getChecksumsUrl, getDownloadUrl, isZipAsset, resolveVersion, verifyChecksum } from "./download.js";
import { withRetries } from "./retry.js";

async function setup() {
  try {
    const version = core.getInput("version");
    const token = core.getInput("github-token");
    const platform = os.platform();
    const arch = os.arch();

    const resolvedVersion = await withRetries(
      () => resolveVersion(version, token),
      { onRetry: logRetry(`resolving Kosli CLI version "${version}"`) }
    );

    let pathToCLI = tc.find("kosli", resolvedVersion);
    if (!pathToCLI) {
      const downloadUrl = getDownloadUrl({ version: resolvedVersion, platform, arch });
      console.log(`installing Kosli CLI from ${downloadUrl} ...`);
      const pathToTarball = await withRetries(
        () => tc.downloadTool(downloadUrl),
        { onRetry: logRetry("downloading Kosli CLI") }
      );
      await verifyDownload({ pathToTarball, version: resolvedVersion, platform, arch });
      const extracted = await extractArchive(
        pathToTarball,
        getAssetFilename({ version: resolvedVersion, platform, arch })
      );
      pathToCLI = await tc.cacheDir(extracted, "kosli", resolvedVersion);
    } else {
      console.log(`using cached Kosli CLI v${resolvedVersion} from ${pathToCLI}`);
    }

    core.addPath(pathToCLI);
    core.setOutput("version", resolvedVersion);
    console.log(`installed Kosli CLI v${resolvedVersion} to ${pathToCLI}`);
  } catch (e) {
    core.setFailed(e);
  }
}

// tc.extractTar runs whichever tar is first on PATH, and GNU tar cannot read a zip.
// Without pwsh, tc.extractZip uses Expand-Archive, which needs a .zip extension.
async function extractArchive(archivePath, assetFilename) {
  if (!isZipAsset(assetFilename)) {
    return tc.extractTar(archivePath);
  }
  const zipPath = `${archivePath}.zip`;
  fs.renameSync(archivePath, zipPath);
  return tc.extractZip(zipPath);
}

// Verify the downloaded asset against the release's SHA-256 checksums file. A
// missing checksums file, a missing entry or a mismatch fails the action.
async function verifyDownload({ pathToTarball, version, platform, arch }) {
  const checksumsUrl = getChecksumsUrl(version);
  let checksumsPath;
  try {
    checksumsPath = await withRetries(
      () => tc.downloadTool(checksumsUrl),
      { onRetry: logRetry("downloading Kosli CLI checksums") }
    );
  } catch (e) {
    throw new Error(`failed to download the checksums file ${checksumsUrl}: ${e.message}`, { cause: e });
  }

  const assetFilename = getAssetFilename({ version, platform, arch });
  const actualHex = crypto.createHash("sha256").update(fs.readFileSync(pathToTarball)).digest("hex");
  const checksumsText = fs.readFileSync(checksumsPath, "utf8");
  verifyChecksum(actualHex, checksumsText, assetFilename);
  console.log(`verified Kosli CLI ${assetFilename} checksum`);
}

function logRetry(label) {
  return ({ attempt, retries, delayMs, error }) => {
    core.warning(
      `${label} failed (attempt ${attempt}/${retries}): ${error.message}. Retrying in ${delayMs}ms.`
    );
  };
}

setup();

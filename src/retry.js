// ECONNRESET / ETIMEDOUT / EAI_AGAIN / EPIPE are clearly transient.
// ENOTFOUND and ECONNREFUSED are deliberately excluded - the download URL is
// hardcoded by this action, so those codes indicate a hard GitHub outage or
// DNS-wide failure where retrying just delays the inevitable.
const TRANSIENT_NETWORK_CODES = new Set([
  "ECONNRESET",
  "ETIMEDOUT",
  "EAI_AGAIN",
  "EPIPE"
]);

export function isTransientError(err) {
  const seen = new Set();
  for (let cur = err; cur && !seen.has(cur); cur = cur.cause) {
    seen.add(cur);
    if (typeof cur.httpStatusCode === "number") {
      return cur.httpStatusCode >= 500 || cur.httpStatusCode === 429 || cur.httpStatusCode === 408;
    }
    if (typeof cur.status === "number" && !(cur.cause && !cur.response)) {
      return cur.status >= 500 || cur.status === 429 || cur.status === 408;
    }
    if (typeof cur.code === "string" && TRANSIENT_NETWORK_CODES.has(cur.code)) {
      return true;
    }
    if (typeof cur.message === "string" && /Unexpected HTTP response:\s*(5\d\d|429|408)/.test(cur.message)) {
      return true;
    }
  }
  return false;
}

// Full-jitter exponential backoff: chosen uniformly from [0, min(maxDelayMs, base * factor^attempt)].
// See AWS Architecture Blog "Exponential Backoff And Jitter". Jitter prevents many parallel CI
// jobs from hammering GitHub in lockstep when an outage clears.
export function computeBackoff(attempt, { baseDelayMs, factor, maxDelayMs }, random = Math.random) {
  const exp = baseDelayMs * Math.pow(factor, attempt);
  const capped = Math.min(maxDelayMs, exp);
  return Math.floor(random() * capped);
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Defaults are tuned to stack on top of @actions/tool-cache's own internal
// retries (3 attempts, ~10-20s waits) without ballooning total time-to-fail.
// With these defaults the outer layer adds at most ~14s of jittered waits.
export async function withRetries(fn, options = {}) {
  const {
    retries = 3,
    baseDelayMs = 2000,
    factor = 2,
    maxDelayMs = 15000,
    shouldRetry = isTransientError,
    onRetry = () => {},
    sleeper = sleep,
    random = Math.random
  } = options;

  let attempt = 0;
  while (true) {
    try {
      return await fn(attempt);
    } catch (err) {
      if (attempt >= retries || !shouldRetry(err)) {
        throw err;
      }
      const delay = computeBackoff(attempt, { baseDelayMs, factor, maxDelayMs }, random);
      onRetry({ attempt: attempt + 1, retries, delayMs: delay, error: err });
      await sleeper(delay);
      attempt++;
    }
  }
}

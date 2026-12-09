// fetch with retries — transient egress/proxy failures should not fail a
// request that would succeed seconds later.
import { curlFetch } from './curl-fetch.mjs';
export async function fetchRetry(url, opts = {}, attempts = 5) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await curlFetch(url, opts);
      if (res.status >= 500 && i < attempts - 1) { await new Promise((r) => setTimeout(r, 3000)); continue; }
      return res;
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  throw lastErr ?? new Error('fetch failed after retries');
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// fetch JSON with a timeout, and retries on network errors / rate limits / server errors
export async function fetchJson(url, options = {}, { retries = 3, timeoutMs = 60000 } = {}) {
  const safeUrl = url.replace(/(app_key|app_id|key)=[^&]+/g, "$1=***");
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      // Network-level failure: timeout, dropped connection, DNS...
      const why = err.name === "TimeoutError" ? `timed out after ${timeoutMs / 1000}s` : `${err.message}${err.cause ? ` (${err.cause.code || err.cause.message})` : ""}`;
      if (attempt < retries) {
        console.warn(`  ! Network problem (${why}), retrying...`);
        await sleep(3000 * 2 ** attempt);
        continue;
      }
      throw new Error(`Network error calling ${safeUrl.split("?")[0]}: ${why}`);
    }
    if (res.ok) return res.json();

    const body = await res.text().catch(() => "");
    const retryable = res.status === 429 || res.status >= 500;
    if (retryable && attempt < retries) {
      await sleep(2000 * 2 ** attempt);
      continue;
    }
    throw new Error(`HTTP ${res.status} from ${safeUrl}: ${body.slice(0, 300)}`);
  }
}

export function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Pull the first JSON array/object out of an AI reply (models sometimes wrap it in text)
export function extractJson(text) {
  const cleaned = String(text || "").replace(/```(?:json)?/gi, "");
  const start = cleaned.search(/[[{]/);
  if (start === -1) throw new Error(`No JSON in AI reply: "${cleaned.slice(0, 120)}"`);
  const open = cleaned[start];
  const close = open === "[" ? "]" : "}";
  const end = cleaned.lastIndexOf(close);
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    // Fallback: pull out each {...} object individually (handles trailing text / cut-off replies)
    const objs = [];
    for (const m of cleaned.matchAll(/\{[^{}]*(?:\[[^\]]*\][^{}]*)*\}/g)) {
      try { objs.push(JSON.parse(m[0])); } catch {}
    }
    if (objs.length) return open === "[" ? objs : objs[0];
    throw new Error(`AI reply was not valid JSON: "${cleaned.slice(0, 120)}"`);
  }
}

export function localParts(date, timezone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return { date: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
}

export function hoursAgo(iso) {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  return (Date.now() - t) / 36e5;
}

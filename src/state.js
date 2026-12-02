// Remembers jobs already emailed and resume versions already reviewed.
// On GitHub this folder is saved between runs with actions/cache.
import fs from "node:fs/promises";
import path from "node:path";

const FILE = path.resolve("state/state.json");
const KEEP_DAYS = 21;

export async function loadState() {
  try {
    return JSON.parse(await fs.readFile(FILE, "utf8"));
  } catch {
    return { seen: {}, resumeHashes: {}, lastSentDate: null };
  }
}

export async function saveState(state) {
  const cutoff = Date.now() - KEEP_DAYS * 864e5;
  for (const [k, t] of Object.entries(state.seen)) if (t < cutoff) delete state.seen[k];
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  await fs.writeFile(FILE, JSON.stringify(state, null, 2));
}

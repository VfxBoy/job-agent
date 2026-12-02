import fs from "node:fs/promises";
import path from "node:path";
import settings from "../settings.js";
import * as adzuna from "./sources/adzuna.js";
import * as jsearch from "./sources/jsearch.js";
import { loadResumes } from "./resumes.js";
import { loadState, saveState } from "./state.js";
import { scoreJobs, reviewResume, discoverTitles } from "./ai/scorer.js";
import { activeProvider, activeModel, checkAiConfigured } from "./ai/providers.js";
import { buildReport, sendEmail } from "./email.js";
import { localParts, hoursAgo } from "./util.js";

const ALL_SOURCES = { adzuna, jsearch };
const DRY_RUN = process.env.DRY_RUN === "1";
const MOCK_JOBS = process.env.MOCK_JOBS === "1";
const PRIORITY_RANK = { high: 0, medium: 1, low: 2 };
const QUICK_TEST = process.env.QUICK_TEST === "1" || process.env.QUICK_TEST === "true";

// Quick test: 1 search per source, 3 jobs scored, no extras — about 4 API calls total.
if (QUICK_TEST) {
  // Broad title so the test always finds something to score
  settings.searches = [settings.searches.find((x) => x.title === "Project Manager") || settings.searches[0]];
  settings.autoDiscoverTitles = false;
  settings.remoteAbroad = { ...settings.remoteAbroad, enabled: false };
  settings.maxJobsToScore = 3;
  settings.minScoreToEmail = 0; // show whatever it finds
  settings.email = { ...settings.email, subjectPrefix: `[TEST] ${settings.email.subjectPrefix}` };
}

// Canada: any job. Outside Canada: only fully remote (no hybrid / on-site).
const NOT_FULLY_REMOTE = /\b(hybrid|on-?site|in[- ]office|in office|relocat)/i;
function locationOk(j) {
  if (!j.abroad) return true;
  const text = `${j.title} ${j.location}`;
  const remote = j.remote || /\b(remote|work from home|wfh|telecommute)\b/i.test(`${text} ${j.description}`);
  return remote && !NOT_FULLY_REMOTE.test(text);
}

async function main() {
  const now = new Date();
  const local = localParts(now, settings.timezone);
  const state = await loadState();

  // --- Only send once a day, at the right local hour (scheduled runs only) ---
  if (QUICK_TEST) console.log("QUICK TEST MODE: 1 search per source, 3 jobs scored, nothing remembered.");
  if (process.env.GITHUB_EVENT_NAME === "schedule" && !QUICK_TEST) {
    if (local.hour < settings.sendHourLocal || local.hour > settings.sendHourLocal + 1) {
      console.log(`It's ${local.hour}:00 in ${settings.timezone}; waiting for ${settings.sendHourLocal}:00. Exiting.`);
      return;
    }
    if (state.lastSentDate === local.date) {
      console.log(`Already sent today's email (${local.date}). Exiting.`);
      return;
    }
  }

  checkAiConfigured();
  console.log(`AI: ${activeProvider()} (${activeModel()})`);

  const resumes = await loadResumes(process.env.RESUMES_DIR || "resumes");
  console.log(`Resumes: ${resumes.map((r) => r.label).join(", ")}`);

  // --- 0. Read resumes and discover extra titles you qualify for ---
  // Runs only when a resume changes; the result is remembered between days.
  const resumeSetHash = resumes.map((r) => r.hash).join(",");
  let newlyDiscovered = false;
  if (settings.autoDiscoverTitles &&
      (state.discovered?.hash !== resumeSetHash || process.env.FORCE_REVIEW === "1")) {
    try {
      const titles = await discoverTitles(resumes);
      state.discovered = { hash: resumeSetHash, titles };
      newlyDiscovered = true;
      console.log(`Titles discovered from resumes: ${titles.map((t) => t.title).join(", ")}`);
    } catch (err) {
      console.error(`  ! Title discovery failed: ${err.message}`);
    }
  }
  const discovered = settings.autoDiscoverTitles ? state.discovered?.titles || [] : [];
  const allSearches = [
    ...settings.searches,
    ...discovered.map((d) => ({ title: d.title, priority: "medium", discovered: true, reason: d.reason })),
  ];

  // --- 1. Fetch jobs ---
  const stats = { fetched: 0, scored: 0, sources: [], errors: [] };
  let jobs = [];

  if (MOCK_JOBS) {
    jobs = JSON.parse(await fs.readFile("test/sample-jobs.json", "utf8")).map((j, i) => ({
      ...j,
      postedAt: new Date(Date.now() - (i + 1) * 36e5).toISOString(),
    }));
    stats.sources.push("sample data");
  } else {
    const active = settings.sources.filter((s) => ALL_SOURCES[s]?.isConfigured());
    const skipped = settings.sources.filter((s) => !active.includes(s));
    if (skipped.length) console.log(`Skipping (no keys): ${skipped.join(", ")}`);
    if (!active.length) throw new Error("No job sources configured. Add ADZUNA_APP_ID/ADZUNA_APP_KEY or RAPIDAPI_KEY.");
    stats.sources = active;

    const locations = settings.locations.length ? settings.locations : [""];
    if (settings.includeRemote && settings.locations.length) locations.push("Remote");

    // Canada (any location) + fully-remote jobs in other countries
    const tasks = [];
    for (const s of allSearches)
      for (const loc of locations) tasks.push({ s, loc, country: settings.country, remoteOnly: loc === "Remote" });
    if (settings.remoteAbroad?.enabled) {
      for (const country of settings.remoteAbroad.countries)
        for (const s of allSearches.filter((x) => settings.remoteAbroad.priorities.includes(x.priority)))
          tasks.push({ s, loc: "", country, remoteOnly: true });
    }

    for (const src of active) {
      for (const { s, loc, country, remoteOnly } of tasks) {
        const label = `"${s.title}"${country !== settings.country ? ` remote (${country.toUpperCase()})` : loc ? ` in ${loc}` : ""}`;
        try {
          const found = await ALL_SOURCES[src].search({
            title: s.title, location: remoteOnly ? "" : loc, country, maxAgeHours: settings.maxAgeHours, remoteOnly,
          });
          found.forEach((j) => {
            j.priority = s.priority;
            j.foundBy = s.title;
            j.fromResume = Boolean(s.discovered);
            j.country = country;
            j.abroad = country !== settings.country;
          });
          jobs.push(...found);
          console.log(`  ${src}: ${label} -> ${found.length}`);
          stats.perSource = stats.perSource || {};
          stats.perSource[src] = (stats.perSource[src] || 0) + found.length;
        } catch (err) {
          console.error(`  ! ${src} ${label}: ${err.message}`);
          stats.errors.push(`${src} failed for ${label}: ${err.message.slice(0, 200)}`);
        }
      }
    }
  }
  stats.fetched = jobs.length;

  // --- 2. Filter: last 24h, title match, de-duplicate, not already emailed ---
  // A job passes if its title contains any keyword from settings OR any searched title
  const norm = (s) => ` ${String(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
  const must = [...settings.titleMustInclude, ...allSearches.map((s) => s.title)].map(norm);
  const exclude = settings.titleExclude.map(norm);
  const byKey = new Map();

  const dropped = { title: 0, excluded: 0, location: 0, tooOld: 0, alreadySent: 0, duplicate: 0 };
  const oldestAges = [];
  for (const j of jobs) {
    const t = norm(j.title);
    if (!must.some((m) => t.includes(m))) { dropped.title++; continue; }
    if (exclude.some((x) => t.includes(x))) { dropped.excluded++; continue; }
    if (!locationOk(j)) { dropped.location++; continue; }
    const age = hoursAgo(j.postedAt);
    if (age != null && age > settings.maxAgeHours) { dropped.tooOld++; oldestAges.push(Math.round(age)); continue; }

    const key = `${t.trim()}|${norm(j.company).trim()}`;
    if (state.seen[key]) { dropped.alreadySent++; continue; }
    const existing = byKey.get(key);
    if (existing) dropped.duplicate++;
    if (!existing || (j.description.length > existing.description.length)) byKey.set(key, { ...j, key });
  }

  const creative = settings.creativeKeywords.map((k) => k.toLowerCase());
  const isCreative = (j) => creative.some((k) => `${j.title} ${j.company} ${j.description}`.toLowerCase().includes(k));
  const titlePriority = (j) => {
    const t = norm(j.title);
    const hit = allSearches.find((s) => t.includes(norm(s.title)));
    return PRIORITY_RANK[hit?.priority ?? j.priority ?? "medium"];
  };

  let candidates = [...byKey.values()]
    .map((j, i) => {
      const t = norm(j.title);
      const inSettings = settings.searches.some((s) => t.includes(norm(s.title)))
        || settings.titleMustInclude.some((k) => t.includes(norm(k)));
      const fromResume = j.fromResume || (!inSettings && discovered.some((d) => t.includes(norm(d.title))));
      return { ...j, fromResume, id: `J${i + 1}` };
    })
    .sort((a, b) =>
      titlePriority(a) - titlePriority(b) ||
      Number(isCreative(b)) - Number(isCreative(a)) ||
      (hoursAgo(a.postedAt) ?? 99) - (hoursAgo(b.postedAt) ?? 99))
    .slice(0, settings.maxJobsToScore);

  console.log(`New candidate jobs after filtering: ${candidates.length}`);
  stats.dropped = Object.entries(dropped).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).join(", ");
  console.log(`Filtered out: ${stats.dropped || "none"}`);
  if (oldestAges.length) console.log(`Ages of 'too old' jobs (hours): ${oldestAges.slice(0, 15).join(", ")}`);

  // --- 3. Resume review (only when a resume changed) ---
  const reviews = [];
  for (const r of QUICK_TEST ? [] : resumes) {
    if (state.resumeHashes[r.label] === r.hash && process.env.FORCE_REVIEW !== "1") continue;
    try {
      reviews.push(await reviewResume(r));
      state.resumeHashes[r.label] = r.hash;
    } catch (err) {
      console.error(`  ! Resume review failed for ${r.label}: ${err.message}`);
    }
  }

  // --- 4. AI scoring ---
  const aiErrors = [];
  const results = candidates.length ? await scoreJobs(candidates, resumes, aiErrors) : new Map();
  stats.candidates = candidates.length;
  for (const m of [...new Set(aiErrors)]) stats.errors.push(`AI: ${m.slice(0, 250)}`);
  const scored = candidates
    .filter((j) => results.has(j.id))
    .map((j) => ({ ...j, ai: results.get(j.id) }))
    .sort((a, b) => b.ai.score - a.ai.score);
  stats.scored = scored.length;
  if (candidates.length && !scored.length && !aiErrors.length) stats.errors.push("AI scoring returned no usable results");

  // --- 5. Email ---
  const dateLabel = new Intl.DateTimeFormat("en-CA", { timeZone: settings.timezone, weekday: "short", month: "short", day: "numeric" }).format(now);
  const report = buildReport({
    scored, reviews, stats, dateLabel,
    provider: `${activeProvider()} / ${activeModel()}`,
    discovered: newlyDiscovered ? discovered : [],
  });

  if (DRY_RUN) {
    await fs.mkdir("out", { recursive: true });
    await fs.writeFile(path.join("out", "report.html"), report.html);
    console.log(`DRY RUN — email not sent. Subject: "${report.subject}". Preview saved to out/report.html`);
  } else {
    await sendEmail(report);
    console.log(`Email sent to ${settings.email.to}: "${report.subject}"`);
    if (!QUICK_TEST) state.lastSentDate = local.date;
  }

  // Remember scored jobs so they aren't emailed again tomorrow
  for (const j of scored) state.seen[j.key] = Date.now();
  if (!DRY_RUN && !QUICK_TEST) await saveState(state);
}

main().catch((err) => {
  console.error(`\nFAILED: ${err.message}`);
  process.exit(1);
});

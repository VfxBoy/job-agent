import settings from "../../settings.js";
import { chat } from "./providers.js";
import { extractJson } from "../util.js";

const RESUME_CHARS = 7000;
const JOB_DESC_CHARS = 1500;

function resumeBlock(resumes) {
  return resumes
    .map((r) => `=== RESUME: "${r.label}" ===\n${r.text.slice(0, RESUME_CHARS)}`)
    .join("\n\n");
}

const SCORING_SYSTEM = `You are an expert recruiter and career coach for creative-industry and project-management roles in Canada.
You compare job postings to a candidate's resumes and give honest, specific advice.
Always reply with valid JSON only — no extra text.`;

/** Score jobs in batches. Returns map of jobId -> result. */
export async function scoreJobs(jobs, resumes, errors = []) {
  const results = new Map();
  const size = settings.ai.jobsPerAiCall;
  const priorities = settings.searches.map((s) => `${s.title} (${s.priority} priority)`).join(", ");
  const labels = resumes.map((r) => `"${r.label}"`).join(", ");

  for (let i = 0; i < jobs.length; i += size) {
    const batch = jobs.slice(i, i + size);
    const jobsText = batch
      .map(
        (j) => `JOB_ID: ${j.id}
Title: ${j.title}
Company: ${j.company}
Location: ${j.location}${j.abroad ? ` [OUTSIDE CANADA: ${String(j.country).toUpperCase()}]` : ""}${j.remote ? " (remote)" : ""}
Salary: ${j.salary || "not listed"}
Description: ${j.description.slice(0, JOB_DESC_CHARS)}`
      )
      .join("\n---\n");

    const user = `CANDIDATE PREFERENCES:
${settings.aboutMe.trim()}
Target titles: ${priorities}

${resumeBlock(resumes)}

JOBS TO SCORE:
${jobsText}

For EACH job return an object:
{
  "id": "<JOB_ID exactly as given>",
  "score": <0-10, how good a fit and how worth applying; judge on the resumes' actual experience even if the title isn't in the target list; boost creative-field roles, lower low-priority titles and roles clearly outside the candidate's experience. For jobs OUTSIDE CANADA: score 0-2 and verdict "Skip" if the posting requires living/working in that country, work authorization there, hybrid or on-site work, or core hours impossible from Toronto>,
  "resume": <which resume to use, one of: ${labels}>,
  "verdict": "Apply" | "Maybe" | "Skip",
  "creative": <true if the employer/role is in a creative field>,
  "why": "<one sentence: why this score>",
  "edits": ["<specific change to the chosen resume for THIS job, e.g. keywords from the posting to add>", "..."] (max 3)
}
Return a JSON array with one object per job.`;

    try {
      const reply = await chat({ system: SCORING_SYSTEM, user, maxTokens: 3000 });
      const parsed = extractJson(reply);
      for (const r of Array.isArray(parsed) ? parsed : [parsed]) {
        if (r?.id) results.set(String(r.id), normalize(r, resumes));
      }
    } catch (err) {
      console.error(`  ! AI scoring failed for batch ${i / size + 1}: ${err.message}`);
      errors.push(err.message);
    }
  }
  return results;
}

function normalize(r, resumes) {
  const score = Math.max(0, Math.min(10, Number(r.score) || 0));
  const resume = resumes.find((x) => x.label.toLowerCase() === String(r.resume || "").toLowerCase())?.label
    || String(r.resume || resumes[0]?.label || "");
  return {
    score,
    resume,
    verdict: ["Apply", "Maybe", "Skip"].includes(r.verdict) ? r.verdict : score >= 7 ? "Apply" : score >= 5 ? "Maybe" : "Skip",
    creative: Boolean(r.creative),
    why: String(r.why || ""),
    edits: Array.isArray(r.edits) ? r.edits.slice(0, 3).map(String) : [],
  };
}

/** Full review of one resume (runs only when a resume file changes). */
export async function reviewResume(resume) {
  const user = `CANDIDATE PREFERENCES:
${settings.aboutMe.trim()}
Target titles: ${settings.searches.map((s) => s.title).join(", ")}

RESUME TO REVIEW ("${resume.label}"):
${resume.text.slice(0, RESUME_CHARS)}

Review this resume for the target roles in the Canadian market. Return JSON:
{
  "score": <0-10 overall readiness>,
  "summary": "<one or two sentences>",
  "strengths": ["...", "..."] (max 3),
  "fixes": ["<specific, actionable edit>", "..."] (max 6, most important first)
}`;
  const reply = await chat({ system: SCORING_SYSTEM, user, maxTokens: 1500 });
  const r = extractJson(reply);
  return {
    label: resume.label,
    score: Math.max(0, Math.min(10, Number(r.score) || 0)),
    summary: String(r.summary || ""),
    strengths: (r.strengths || []).slice(0, 3).map(String),
    fixes: (r.fixes || []).slice(0, 6).map(String),
  };
}

/** Read the resumes and suggest extra job titles the candidate qualifies for. */
export async function discoverTitles(resumes) {
  const already = settings.searches.map((s) => s.title).join(", ");
  const user = `CANDIDATE PREFERENCES:
${settings.aboutMe.trim()}

${resumeBlock(resumes)}

SUGGEST TITLES: The candidate already searches for: ${already}.
Based on the actual experience in these resumes, list up to ${settings.maxDiscoveredTitles} OTHER job titles
they are genuinely qualified for and that are commonly posted on Canadian job boards.
Prefer creative-industry roles (VFX, animation, film/TV, post-production, games, agencies) but include
any strong fit. Use short, standard titles as they appear in job postings (2-4 words). Do not repeat or
trivially reword titles already searched.

Return JSON: [{"title": "<job title>", "reason": "<which experience in the resume makes them a fit>"}]`;
  const reply = await chat({ system: SCORING_SYSTEM, user, maxTokens: 1000 });
  const parsed = extractJson(reply);
  const existing = new Set(settings.searches.map((s) => s.title.toLowerCase()));
  return (Array.isArray(parsed) ? parsed : [])
    .filter((t) => t?.title && !existing.has(String(t.title).toLowerCase()))
    .slice(0, settings.maxDiscoveredTitles)
    .map((t) => ({ title: String(t.title).trim(), reason: String(t.reason || "") }));
}
